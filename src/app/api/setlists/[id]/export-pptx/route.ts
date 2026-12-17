import { UUID_RE } from "@/lib/validation";
import { NextResponse } from "next/server";
import { getSetlist } from "@/lib/setlists";
import { buildSlides } from "@/lib/pptx-slides";
import { pptxContentDisposition } from "@/lib/pptx-layout";
import { writePptx } from "@/lib/pptx-write";

// Un power enorme no debe colgar el servidor armando cientos de hojas.
export const maxDuration = 60;
const MAX_SONGS = 60;
const MAX_SLIDES = 400;


export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  // Igual que ver el power: público por link, sin necesitar la clave de admin.
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
  }

  try {
    return await buildPptxResponse(id);
  } catch (err) {
    console.error("GET /api/setlists/[id]/export-pptx failed:", err);
    return NextResponse.json({ error: "No pudimos armar el PowerPoint. Probá de nuevo." }, { status: 500 });
  }
}

async function buildPptxResponse(id: string): Promise<NextResponse> {
  const setlist = await getSetlist(id);
  if (!setlist) {
    return NextResponse.json({ error: "No encontramos ese power." }, { status: 404 });
  }

  const songCount = setlist.songs.length;
  if (songCount > MAX_SONGS) {
    return NextResponse.json(
      { error: `El power tiene ${songCount} canciones y se pueden exportar hasta ${MAX_SONGS}. Armá dos powers más chicos.` },
      { status: 413 }
    );
  }

  const slidesData = await buildSlides(setlist);

  if (!slidesData.some((d) => d.kind === "song")) {
    return NextResponse.json({ error: "El power no tiene canciones." }, { status: 400 });
  }

  if (slidesData.length > MAX_SLIDES) {
    return NextResponse.json(
      { error: `El power genera ${slidesData.length} diapositivas y el máximo es ${MAX_SLIDES}. Armá dos powers más chicos.` },
      { status: 413 }
    );
  }

  const buffer = await writePptx(slidesData);

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      // Con tildes y ñ: filename ASCII de respaldo + filename* UTF-8 (RFC 5987).
      "Content-Disposition": pptxContentDisposition(setlist.title),
      // Sin caché: el archivo refleja el power tal como está AHORA (un músico lo baja
      // minutos antes del culto, justo después de que alguien lo editó) y un caché
      // compartido serviría una versión vieja. El costo de armarlo es por descarga manual.
      "Cache-Control": "private, no-store",
    },
  });
}
