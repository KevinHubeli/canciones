import PptxGenJS from "pptxgenjs";
import {
  CHORD_COLOR,
  COL_GAP_IN,
  COL_HEIGHT_IN,
  COL_TOP_IN,
  MARGIN_X_IN,
  SLIDE_HEIGHT_IN,
  SECTION_COLOR,
  SLIDE_WIDTH_IN,
  STANZA_GAP,
  columnWidthIn,
} from "@/lib/pptx-layout";
import { songSlideInfo, type Slide } from "@/lib/pptx-slides";

const HEADER_RIGHT_IN = 2.5;

/** Escribe el archivo .pptx a partir de las diapositivas ya armadas (ver buildSlides). */
export async function writePptx(slides: Slide[]): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "WIDE", width: SLIDE_WIDTH_IN, height: SLIDE_HEIGHT_IN });
  pptx.layout = "WIDE";

  for (const d of slides) {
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
      w: SLIDE_WIDTH_IN - MARGIN_X_IN * 2 - HEADER_RIGHT_IN,
      h: 0.5,
      fontSize: 18,
      color: "111111",
      bold: true,
      fontFace: "Arial",
      fit: "shrink",
    });
    slide.addText(songSlideInfo(d), {
      x: SLIDE_WIDTH_IN - MARGIN_X_IN - HEADER_RIGHT_IN,
      y: 0.25,
      w: HEADER_RIGHT_IN,
      h: 0.5,
      fontSize: 14,
      color: SECTION_COLOR,
      align: "right",
      fontFace: "Arial",
    });
    const width = columnWidthIn(d.columnsPerPage);
    d.columns.forEach((runs, colIdx) => {
      if (runs.length === 0) return;
      slide.addText(
        runs.map((r) => ({
          text: r.text,
          options: { ...r.options, fontSize: r.gap ? d.fontSize * STANZA_GAP : d.fontSize },
        })),
        {
          x: MARGIN_X_IN + colIdx * (width + COL_GAP_IN),
          y: COL_TOP_IN,
          w: width,
          h: COL_HEIGHT_IN,
          fontSize: d.fontSize,
          fontFace: "Courier New",
          align: "left",
          valign: "top",
          // Los renglones ya vienen cortados a medida: si el programa los vuelve a
          // cortar por un pelo, el acorde queda separado de su letra.
          wrap: false,
        }
      );
    });
  }

  return (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
}
