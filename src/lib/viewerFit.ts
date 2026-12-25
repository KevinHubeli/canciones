import { parseSongLine, wrapLine } from "@/lib/chords";

/**
 * "Canción entera en pantalla": con el celular acostado el visor elige solo el
 * tamaño de letra y la cantidad de columnas para que toda la canción entre sin
 * desplazar, igual que una hoja del PowerPoint.
 */

// Altos de renglón en em; tienen que coincidir con las clases "dense" de ChordLine
// (leading-[1.2], pt-[1.05em] para la fila de acordes y h-[0.6em] para el renglón vacío).
const LYRIC_EM = 1.2;
const CHORD_EM = 1.05;
const BLANK_EM = 0.6;

export const FIT_MAX_FONT_PX = 28;
export const FIT_MIN_FONT_PX = 11;
export const FIT_COLUMN_GAP_PX = 28;
const MAX_COLUMNS = 4;
const MIN_CHARS = 18;
// Hasta qué parte de los renglones se acepta cortar para ganar tamaño de letra.
const MAX_SPLIT_RATIO = 0.15;

export type SongFit = {
  fontSizePx: number;
  columns: number;
  maxChars: number;
  columnWidthPx: number;
};

export type FitBox = {
  /** Ancho útil para el texto, sin el padding del contenedor. */
  width: number;
  /** Alto útil de cada columna. */
  height: number;
  /** Ancho de un carácter monoespaciado dividido por el tamaño de letra. */
  chRatio: number;
  /** Alto que hay que dejar libre al pie de la última columna (botón flotante). */
  reserveLastPx?: number;
};

/** Alto (en em) de cada fila que dibuja el visor, y cuántos renglones hubo que cortar. */
export function rowHeightsEm(lines: string[], maxChars: number): { heights: number[]; splits: number } {
  const heights: number[] = [];
  let splits = 0;
  for (const line of lines) {
    const { lyrics, chords } = parseSongLine(line);
    const rows = wrapLine(
      lyrics,
      chords.map((c) => ({ index: c.index, label: c.chord })),
      maxChars
    );
    splits += rows.length - 1;
    for (const row of rows) {
      if (chords.length === 0) heights.push(row.lyrics.trim() === "" ? BLANK_EM : LYRIC_EM);
      else if (row.chords.length === 0) heights.push(LYRIC_EM);
      else heights.push(row.lyrics.trim() === "" ? CHORD_EM : CHORD_EM + LYRIC_EM);
    }
  }
  return { heights, splits };
}

/** Columnas que ocupan esas filas llenándolas de arriba abajo, sin partir ninguna. */
export function columnsNeeded(heightsPx: number[], columnHeight: number, columns: number, reserveLastPx: number): number {
  let col = 0;
  let used = 0;
  for (const h of heightsPx) {
    const cap = col >= columns - 1 ? columnHeight - reserveLastPx : columnHeight;
    if (used > 0 && used + h > cap) {
      col++;
      used = 0;
    }
    used += h;
  }
  return heightsPx.length === 0 ? 0 : col + 1;
}

export function fitSong(lines: string[], box: FitBox): SongFit | null {
  const textLines = Math.max(1, lines.filter((l) => l.trim() !== "").length);
  // Un margen chico por si el navegador redondea distinto que esta cuenta.
  const height = box.height * 0.985;
  let fallback: SongFit | null = null;
  for (let fontSizePx = FIT_MAX_FONT_PX; fontSizePx >= FIT_MIN_FONT_PX; fontSizePx--) {
    for (let columns = 1; columns <= MAX_COLUMNS; columns++) {
      const columnWidthPx = (box.width - FIT_COLUMN_GAP_PX * (columns - 1)) / columns;
      const maxChars = Math.floor(columnWidthPx / (box.chRatio * fontSizePx));
      if (maxChars < MIN_CHARS) break;
      const { heights, splits } = rowHeightsEm(lines, maxChars);
      const needed = columnsNeeded(
        heights.map((h) => h * fontSizePx),
        height,
        columns,
        box.reserveLastPx ?? 0
      );
      if (needed > columns) continue;
      const fit = { fontSizePx, columns, maxChars, columnWidthPx };
      if (splits / textLines <= MAX_SPLIT_RATIO) return fit;
      fallback ??= fit;
    }
  }
  return fallback;
}

/** Canción que no entra ni con la letra mínima: columnas chicas que se recorren hacia el costado. */
export function overflowColumns(box: Pick<FitBox, "width" | "chRatio">): SongFit {
  const columns = 3;
  const fontSizePx = FIT_MIN_FONT_PX + 1;
  const columnWidthPx = (box.width - FIT_COLUMN_GAP_PX * (columns - 1)) / columns;
  return { fontSizePx, columns, columnWidthPx, maxChars: Math.max(MIN_CHARS, Math.floor(columnWidthPx / (box.chRatio * fontSizePx))) };
}
