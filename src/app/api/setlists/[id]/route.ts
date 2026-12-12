import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedSession } from "@/lib/session";
import {
  SETLIST_MAX_DIVIDERS,
  isUuid,
  parseNotes,
  parseServiceDate,
  parseSetlistTitle,
  parseSongIds,
  parseTranspose,
  sameTranspose,
} from "@/lib/validation";
import { deleteSetlist, getSetlist, getSetlistRow, updateSetlist } from "@/lib/setlists";
import { logAudit } from "@/lib/audit";
import { sanitizeDividers, type SetlistDivider } from "@/lib/dividers";
import { readTranspose } from "@/lib/setlistData";
import { INVALID_REQUEST, isStale, parseExpectedUpdatedAt, readJsonObject } from "@/lib/http";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Ver un power puntual es público (por link, sin listar): así cualquier
  // músico puede abrirlo en su celular sin necesitar la clave de admin.
  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
  }
  try {
    const setlist = await getSetlist(id);
    if (!setlist) {
      return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
    }
    return NextResponse.json({ setlist });
  } catch (err) {
    console.error("GET /api/setlists/[id] failed:", err);
    return NextResponse.json({ error: "No pudimos cargar el power." }, { status: 500 });
  }
}

const CONFLICT_MESSAGE =
  "Otra persona modificó este power mientras lo editabas. Revisá los cambios antes de guardar.";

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
    return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
  }

  const body = await readJsonObject(request);
  if (!body) return NextResponse.json({ error: INVALID_REQUEST }, { status: 400 });

  const expectedMs = parseExpectedUpdatedAt(body.expectedUpdatedAt);
  if (expectedMs === null) {
    return NextResponse.json({ error: INVALID_REQUEST }, { status: 400 });
  }

  const update: Partial<{
    title: string;
    songIds: string[];
    transpose: Record<string, number>;
    dividers: SetlistDivider[];
    serviceDate: string | null;
    notes: string | null;
  }> = {};
  if (body.title !== undefined) {
    // Un nombre explícitamente vacío es un error, no "no tocar el nombre".
    const title = parseSetlistTitle(body.title);
    if (!title.ok) {
      const error = typeof body.title === "string" && !body.title.trim()
        ? "El nombre del power no puede estar vacío."
        : title.error;
      return NextResponse.json({ error }, { status: 400 });
    }
    update.title = title.value;
  }
  if (body.songIds !== undefined) {
    const songIds = parseSongIds(body.songIds);
    if (!songIds.ok) return NextResponse.json({ error: songIds.error }, { status: 400 });
    update.songIds = songIds.value;
  }
  if (Array.isArray(body.dividers) && body.dividers.length > SETLIST_MAX_DIVIDERS) {
    return NextResponse.json(
      { error: `Un power puede tener hasta ${SETLIST_MAX_DIVIDERS} divisores.` },
      { status: 400 }
    );
  }
  if (body.transpose !== undefined && body.transpose !== null) {
    if (typeof body.transpose !== "object" || Array.isArray(body.transpose)) {
      return NextResponse.json({ error: INVALID_REQUEST }, { status: 400 });
    }
  }
  if (body.serviceDate !== undefined) {
    const serviceDate = parseServiceDate(body.serviceDate);
    if (!serviceDate.ok) return NextResponse.json({ error: serviceDate.error }, { status: 400 });
    update.serviceDate = serviceDate.value;
  }
  if (body.notes !== undefined) {
    const notes = parseNotes(body.notes);
    if (!notes.ok) return NextResponse.json({ error: notes.error }, { status: 400 });
    update.notes = notes.value;
  }

  const hasTranspose = body.transpose !== undefined && body.transpose !== null;
  const hasDividers = Array.isArray(body.dividers);
  if (Object.keys(update).length === 0 && !hasTranspose && !hasDividers) {
    return NextResponse.json({ error: "No hay cambios para guardar." }, { status: 400 });
  }

  try {
    const stored = await getSetlistRow(id);
    if (!stored) {
      return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
    }

    const force = body.force === true;
    if (isStale(expectedMs, stored.updatedAt, force)) {
      const current = await getSetlist(id);
      if (!current) {
        return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
      }
      return NextResponse.json({ error: CONFLICT_MESSAGE, conflict: true, current }, { status: 409 });
    }

    // Lo que valen las canciones y los divisores una vez aplicado el cambio.
    const finalSongIds = update.songIds ?? stored.songIds;
    if (hasDividers) {
      update.dividers = sanitizeDividers(body.dividers, finalSongIds.length);
    } else if (update.songIds) {
      // Si la lista se achicó, los divisores guardados no pueden quedar más allá del final.
      const kept = sanitizeDividers(stored.dividers, finalSongIds.length);
      if (JSON.stringify(kept) !== JSON.stringify(stored.dividers)) update.dividers = kept;
    }
    // Los tonos solo valen para canciones que están en el power: los de las que
    // se sacaron no quedan guardados para siempre.
    if (hasTranspose) {
      update.transpose = parseTranspose(body.transpose, finalSongIds);
    } else if (update.songIds) {
      const stale = readTranspose(stored.transpose);
      const pruned = parseTranspose(stale, finalSongIds);
      if (!sameTranspose(stale, pruned)) update.transpose = pruned;
    }

    const setlist = await updateSetlist(id, update, { expectedMs: force ? undefined : expectedMs });
    if (!setlist) {
      // O alguien lo cambió justo ahora (conflicto) o ya no existe.
      const current = await getSetlist(id);
      if (!current) {
        return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
      }
      return NextResponse.json({ error: CONFLICT_MESSAGE, conflict: true, current }, { status: 409 });
    }
    await logAudit({
      action: "update",
      entity: "setlist",
      entityId: setlist.id,
      title: setlist.title,
      username: session.username,
    });
    return NextResponse.json({ setlist });
  } catch (err) {
    console.error("PATCH /api/setlists/[id] failed:", err);
    return NextResponse.json({ error: "No se pudo guardar el power." }, { status: 500 });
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
    return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
  }
  try {
    const title = await deleteSetlist(id);
    if (title === null) {
      return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
    }
    await logAudit({
      action: "delete",
      entity: "setlist",
      entityId: id,
      title,
      username: session.username,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/setlists/[id] failed:", err);
    return NextResponse.json({ error: "No se pudo eliminar el power." }, { status: 500 });
  }
}
