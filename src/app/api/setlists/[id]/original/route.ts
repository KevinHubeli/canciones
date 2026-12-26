import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedSession } from "@/lib/session";
import { UUID_RE } from "@/lib/validation";
import { pptxContentDisposition } from "@/lib/pptx-layout";
import { ORIGINAL_MAX_BYTES, getOriginal, saveOriginal } from "@/lib/setlistFiles";

const NOT_FOUND = "No encontramos ese power.";

/** Descarga el PowerPoint original del power. Público por link, igual que el power. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
  try {
    const file = await getOriginal(id);
    if (!file) {
      return NextResponse.json({ error: "Este power no tiene un PowerPoint original guardado." }, { status: 404 });
    }
    return new NextResponse(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "Content-Disposition": pptxContentDisposition(file.name),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    console.error("GET /api/setlists/[id]/original failed:", err);
    return NextResponse.json({ error: "No pudimos descargar el archivo. Probá de nuevo." }, { status: 500 });
  }
}

/** Guarda el PowerPoint original: el cuerpo del pedido es el archivo y el nombre va en ?name=. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getAuthenticatedSession())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });

  const tooBig = NextResponse.json(
    { error: `El archivo pesa más de ${ORIGINAL_MAX_BYTES / 1024 / 1024} MB y no se puede guardar.` },
    { status: 413 }
  );
  if (Number(request.headers.get("content-length") ?? 0) > ORIGINAL_MAX_BYTES) return tooBig;

  try {
    const bytes = Buffer.from(await request.arrayBuffer());
    if (bytes.length > ORIGINAL_MAX_BYTES) return tooBig;
    // Un .pptx es un zip: empieza con "PK".
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      return NextResponse.json({ error: "El archivo no es un PowerPoint (.pptx)." }, { status: 400 });
    }
    const name =
      (request.nextUrl.searchParams.get("name") ?? "")
        .replace(/\.pptx$/i, "")
        .replace(/[\u0000-\u001f]/g, "")
        .trim()
        .slice(0, 200) || "power";
    if (!(await saveOriginal(id, name, bytes))) {
      return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
    }
    return NextResponse.json({ ok: true, name, size: bytes.length });
  } catch (err) {
    console.error("PUT /api/setlists/[id]/original failed:", err);
    return NextResponse.json({ error: "No pudimos guardar el archivo." }, { status: 500 });
  }
}
