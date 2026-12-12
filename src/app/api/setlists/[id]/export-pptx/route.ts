import { UUID_RE } from "@/lib/validation";
import { NextResponse } from "next/server";
import PptxGenJS from "pptxgenjs";
import { getSetlist } from "@/lib/setlists";
import { buildSlides } from "@/lib/pptx-slides";
import {
  COL_GAP_IN,
  COL_HEIGHT_IN,
  COL_TOP_IN,
  COL_WIDTH_IN,
  CHORD_COLOR,
  MARGIN_X_IN,
  pptxContentDisposition,
  SLIDE_HEIGHT_IN,
  SLIDE_WIDTH_IN,
} from "@/lib/pptx-layout";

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

  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "WIDE", width: SLIDE_WIDTH_IN, height: SLIDE_HEIGHT_IN });
  pptx.layout = "WIDE";

  for (const d of slidesData) {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    if (d.kind === "divider") {
      slide.addText(d.name, {
        x: 0,
        y: SLIDE_HEIGHT_IN / 2 - 0.9,
        w: SLIDE_WIDTH_IN,
        h: 1.4,
        fontSize: 66,
        bold: true,
        color: "111111",
        align: "center",
        valign: "middle",
        fontFace: "Arial",
        charSpacing: 6,
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: SLIDE_WIDTH_IN / 2 - 1.2,
        y: SLIDE_HEIGHT_IN / 2 + 0.7,
        w: 2.4,
        h: 0.06,
        fill: { color: CHORD_COLOR },
        line: { color: CHORD_COLOR, width: 0 },
      });
      continue;
    }
    slide.addText(d.title.toUpperCase(), {
      x: MARGIN_X_IN,
      y: 0.25,
      w: SLIDE_WIDTH_IN - MARGIN_X_IN * 2 - 1,
      h: 0.5,
      fontSize: 18,
      color: "111111",
      bold: true,
      fontFace: "Arial",
    });
    if (d.count > 1) {
      slide.addText(`${d.index + 1}/${d.count}`, {
        x: SLIDE_WIDTH_IN - MARGIN_X_IN - 1,
        y: 0.25,
        w: 1,
        h: 0.5,
        fontSize: 14,
        color: "8C8680",
        align: "right",
        fontFace: "Arial",
      });
    }
    d.columns.forEach((colRuns, colIdx) => {
      if (colRuns.length === 0) return;
      slide.addText(colRuns, {
        x: MARGIN_X_IN + colIdx * (COL_WIDTH_IN + COL_GAP_IN),
        y: COL_TOP_IN,
        w: COL_WIDTH_IN,
        h: COL_HEIGHT_IN,
        fontSize: d.fontSize,
        fontFace: "Courier New",
        align: "left",
        valign: "top",
        lineSpacingMultiple: 1.0,
      });
    });
  }

  const buffer = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;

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
