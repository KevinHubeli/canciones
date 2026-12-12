import { NextRequest, NextResponse } from "next/server";
import { deleteSong, findSongWithSameTitle, getSong, updateSong } from "@/lib/songs";
import { getAuthenticatedSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { normalizePlainChords } from "@/lib/chords";
import { SONG_TAGS } from "@/lib/tags";
import { normalizeTitle } from "@/lib/text";
import { saveVersion } from "@/lib/versions";
import { INVALID_REQUEST, isStale, parseExpectedUpdatedAt, readJsonObject } from "@/lib/http";
import { checkSongTextLengths, isUuid, parseBpm, parseNotes } from "@/lib/validation";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "No encontramos esa canción." }, { status: 404 });
  }
  try {
    const song = await getSong(id);
    if (!song) {
      return NextResponse.json({ error: "No encontramos esa canción." }, { status: 404 });
    }
    return NextResponse.json({ song });
  } catch (err) {
    console.error("GET /api/songs/[id] failed:", err);
    return NextResponse.json({ error: "No pudimos cargar la canción." }, { status: 500 });
  }
}

const CONFLICT_MESSAGE =
  "Otra persona modificó esta canción mientras la editabas. Revisá los cambios antes de guardar.";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "No encontramos esa canción." }, { status: 404 });
  }

  const body = await readJsonObject(request);
  if (!body) return NextResponse.json({ error: INVALID_REQUEST }, { status: 400 });

  const tooLongError = checkSongTextLengths(body);
  if (tooLongError) return NextResponse.json({ error: tooLongError }, { status: 400 });

  // Un título explícitamente vacío (o que no es texto) es un error, no "no tocar el título".
  if (body.title !== undefined && (typeof body.title !== "string" || !body.title.trim())) {
    return NextResponse.json({ error: "El título no puede estar vacío." }, { status: 400 });
  }
  const expectedMs = parseExpectedUpdatedAt(body.expectedUpdatedAt);
  if (expectedMs === null) {
    return NextResponse.json({ error: INVALID_REQUEST }, { status: 400 });
  }

  const update: Partial<{
    title: string;
    artist: string;
    originalKey: string;
    category: string | null;
    tags: string[];
    body: string;
    bpm: number | null;
    notes: string | null;
  }> = {};
  if (typeof body.title === "string") update.title = body.title.trim();
  if (typeof body.artist === "string") update.artist = body.artist.trim();
  if (typeof body.originalKey === "string" && body.originalKey.trim())
    update.originalKey = body.originalKey.trim();
  if (typeof body.category === "string") update.category = body.category.trim() || null;
  if (Array.isArray(body.tags)) {
    update.tags = body.tags.filter(
      (t): t is string => typeof t === "string" && (SONG_TAGS as readonly string[]).includes(t)
    );
  }
  if (typeof body.body === "string" && body.body.trim()) update.body = normalizePlainChords(body.body);

  if (body.bpm !== undefined) {
    const bpm = parseBpm(body.bpm);
    if (!bpm.ok) return NextResponse.json({ error: bpm.error }, { status: 400 });
    update.bpm = bpm.value;
  }
  if (body.notes !== undefined) {
    const notes = parseNotes(body.notes);
    if (!notes.ok) return NextResponse.json({ error: notes.error }, { status: 400 });
    update.notes = notes.value;
  }

  // Sin ningún campo que se pueda guardar no hay nada que hacer (y no se
  // tocaría updatedAt ni el historial por un pedido vacío).
  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "No hay cambios para guardar." }, { status: 400 });
  }

  try {
    const previous = await getSong(id);
    if (!previous) {
      return NextResponse.json({ error: "No encontramos esa canción." }, { status: 404 });
    }

    const force = body.force === true;
    if (isStale(expectedMs, new Date(previous.updatedAt), force)) {
      return NextResponse.json(
        { error: CONFLICT_MESSAGE, conflict: true, current: previous },
        { status: 409 }
      );
    }

    // Si no cambia nada respecto de lo guardado, no se escribe (ni se toca
    // updatedAt, ni el historial, ni el registro de cambios).
    const unchanged = (Object.keys(update) as (keyof typeof update)[]).every(
      (k) => JSON.stringify(update[k]) === JSON.stringify(previous[k])
    );
    if (unchanged) return NextResponse.json({ song: previous });

    // Igual que al crear: si el título nuevo ya lo tiene OTRA canción, se avisa
    // (con force: true se guarda igual).
    if (
      update.title !== undefined &&
      !force &&
      body.allowDuplicate !== true &&
      normalizeTitle(update.title) !== normalizeTitle(previous.title)
    ) {
      const existing = await findSongWithSameTitle(update.title, id);
      if (existing) {
        return NextResponse.json(
          { error: `Ya hay una canción con el título "${existing.title}".`, duplicateOf: existing },
          { status: 409 }
        );
      }
    }

    // Con expectedUpdatedAt el UPDATE exige que nadie haya cambiado la fila
    // entre la lectura y la escritura; si alguien se coló, vuelve null.
    const song = await updateSong(id, update, {
      expectedMs: force ? undefined : expectedMs,
    });
    if (!song) {
      // O cambió justo ahora (conflicto) o ya no existe / está en la papelera.
      const current = await getSong(id);
      if (!current) {
        return NextResponse.json({ error: "No encontramos esa canción." }, { status: 404 });
      }
      return NextResponse.json({ error: CONFLICT_MESSAGE, conflict: true, current }, { status: 409 });
    }
    // Historial: se guarda cómo estaba antes, solo si cambió algo del contenido.
    // (Ninguno de los dos rompe el pedido si falla, así que van juntos.)
    const contentChanged =
      song.title !== previous.title ||
      song.artist !== previous.artist ||
      song.originalKey !== previous.originalKey ||
      song.body !== previous.body;
    await Promise.all([
      contentChanged ? saveVersion(previous, "update", session.username) : undefined,
      logAudit({
        action: "update",
        entity: "song",
        entityId: song.id,
        title: song.title,
        username: session.username,
      }),
    ]);
    return NextResponse.json({ song });
  } catch (err) {
    console.error("PATCH /api/songs/[id] failed:", err);
    return NextResponse.json({ error: "No se pudo guardar la canción." }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "No encontramos esa canción." }, { status: 404 });
  }

  try {
    // Va a la papelera y devuelve su último estado, que se guarda en el historial.
    const deleted = await deleteSong(id);
    if (!deleted) {
      return NextResponse.json({ error: "No encontramos esa canción." }, { status: 404 });
    }
    await Promise.all([
      saveVersion(deleted, "delete", session.username),
      logAudit({
        action: "delete",
        entity: "song",
        entityId: id,
        title: deleted.title,
        username: session.username,
      }),
    ]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/songs/[id] failed:", err);
    return NextResponse.json({ error: "No se pudo eliminar la canción." }, { status: 500 });
  }
}
