import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedSession } from "@/lib/session";
import {
  SETLIST_MAX_DIVIDERS,
  parseNotes,
  parseServiceDate,
  parseSetlistTitle,
  parseSongIds,
  parseTranspose,
} from "@/lib/validation";
import { createSetlist, listSetlists } from "@/lib/setlists";
import { logAudit } from "@/lib/audit";
import { sanitizeDividers } from "@/lib/dividers";
import { INVALID_REQUEST, readJsonObject } from "@/lib/http";

export async function GET() {
  if (!(await getAuthenticatedSession())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  try {
    const setlists = await listSetlists();
    return NextResponse.json({ setlists });
  } catch (err) {
    console.error("GET /api/setlists failed:", err);
    return NextResponse.json({ error: "No pudimos cargar los powers." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const body = await readJsonObject(request);
  if (!body) return NextResponse.json({ error: INVALID_REQUEST }, { status: 400 });

  const title = parseSetlistTitle(body.title);
  if (!title.ok) return NextResponse.json({ error: title.error }, { status: 400 });
  // Sin lista de canciones se crea un power vacío; si viene algo que no es una lista, es un error.
  const songIds = parseSongIds(body.songIds ?? []);
  if (!songIds.ok) return NextResponse.json({ error: songIds.error }, { status: 400 });
  if (Array.isArray(body.dividers) && body.dividers.length > SETLIST_MAX_DIVIDERS) {
    return NextResponse.json(
      { error: `Un power puede tener hasta ${SETLIST_MAX_DIVIDERS} divisores.` },
      { status: 400 }
    );
  }
  const transpose = parseTranspose(body.transpose, songIds.value);
  const dividers = sanitizeDividers(body.dividers, songIds.value.length);
  const serviceDate = parseServiceDate(body.serviceDate);
  if (!serviceDate.ok) return NextResponse.json({ error: serviceDate.error }, { status: 400 });
  const notes = parseNotes(body.notes);
  if (!notes.ok) return NextResponse.json({ error: notes.error }, { status: 400 });

  try {
    const setlist = await createSetlist({
      title: title.value,
      songIds: songIds.value,
      transpose,
      dividers,
      serviceDate: serviceDate.value,
      notes: notes.value,
    });
    await logAudit({
      action: "create",
      entity: "setlist",
      entityId: setlist.id,
      title: setlist.title,
      username: session.username,
    });
    return NextResponse.json({ setlist });
  } catch (err) {
    console.error("POST /api/setlists failed:", err);
    return NextResponse.json({ error: "No se pudo guardar el power." }, { status: 500 });
  }
}
