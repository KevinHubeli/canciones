import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedSession } from "@/lib/session";
import { isUuid } from "@/lib/validation";
import { INVALID_REQUEST, readJsonObject } from "@/lib/http";
import { endLive, getLive, setLive } from "@/lib/live";

type Params = { params: Promise<{ id: string }> };

const NOT_FOUND = "No encontramos ese power.";

/** Qué se está tocando. Público como el power: lo consulta el celular de cada músico. */
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
  try {
    return NextResponse.json(
      { live: await getLive(id) },
      // Todo el equipo pregunta a la vez: el borde responde con la misma copia
      // durante un segundo y a la base le llega una sola consulta.
      { headers: { "Cache-Control": "public, max-age=0, s-maxage=1" } }
    );
  } catch (err) {
    console.error("GET /api/setlists/[id]/live failed:", err);
    return NextResponse.json({ error: "No pudimos ver qué se está tocando." }, { status: 500 });
  }
}

/** Empieza a dirigir (take: true) o avisa que se pasó a otra canción. Hace falta estar logueado. */
export async function PUT(request: NextRequest, { params }: Params) {
  const session = await getAuthenticatedSession();
  if (!session) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
  const body = await readJsonObject(request);
  if (!body || !isUuid(body.songId) || !isUuid(body.deviceId) || !Number.isSafeInteger(body.seq)) {
    return NextResponse.json({ error: INVALID_REQUEST }, { status: 400 });
  }
  const { songId, deviceId } = body;
  const take = body.take === true;
  try {
    const applied = await setLive({
      setlistId: id,
      songId,
      leader: session.username,
      leaderId: deviceId,
      seq: body.seq as number,
      take,
    });
    const live = await getLive(id);
    if (applied || live?.leaderId === deviceId) return NextResponse.json({ live });
    if (take) {
      return NextResponse.json({ error: "Esa canción ya no está en el power." }, { status: 404 });
    }
    return NextResponse.json({ error: "Ya no estás dirigiendo.", live }, { status: 409 });
  } catch (err) {
    console.error("PUT /api/setlists/[id]/live failed:", err);
    return NextResponse.json({ error: "No se pudo avisar al equipo." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  if (!(await getAuthenticatedSession())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const { id } = await params;
  const deviceId = request.nextUrl.searchParams.get("device");
  if (!isUuid(id) || !isUuid(deviceId)) {
    return NextResponse.json({ error: INVALID_REQUEST }, { status: 400 });
  }
  try {
    await endLive(id, deviceId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/setlists/[id]/live failed:", err);
    return NextResponse.json({ error: "No se pudo terminar." }, { status: 500 });
  }
}
