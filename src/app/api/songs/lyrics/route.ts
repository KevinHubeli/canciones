import { NextResponse } from "next/server";
import { getAuthenticatedSession } from "@/lib/session";
import { listSongBodies } from "@/lib/songs";

/** Letra de todas las canciones, para que el importador de powers reconozca las que ya están cargadas. */
export async function GET() {
  if (!(await getAuthenticatedSession())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  try {
    return NextResponse.json({ songs: await listSongBodies() });
  } catch (err) {
    console.error("GET /api/songs/lyrics failed:", err);
    return NextResponse.json({ error: "No pudimos leer las canciones." }, { status: 500 });
  }
}
