import {
  isChordName,
  normalizePlainChordLines,
  parseSongLine,
  prefersFlats,
  toEnglishNotation,
  transposeChord,
  type ParsedChord,
} from "@/lib/chords";

/**
 * Un pedazo de texto con su color. `breakLine: false` quiere decir que el
 * siguiente sigue en el mismo renglón ("INTRO  Am F C G"). `gap` es el
 * espacio entre estrofas: un renglón vacío más bajo que los demás.
 */
export type Run = {
  text: string;
  options: { color: string; breakLine: boolean; bold?: boolean };
  gap?: boolean;
};

export const CHORD_COLOR = "E4002B";
export const LYRIC_COLOR = "111111";
export const SECTION_COLOR = "6B6560";

export const SLIDE_WIDTH_IN = 13.333;
export const SLIDE_HEIGHT_IN = 7.5;
export const MARGIN_X_IN = 0.5;
export const COL_GAP_IN = 0.5;
export const COL_TOP_IN = 0.9;
export const COL_HEIGHT_IN = 6.4;

export const LINE_HEIGHT_FACTOR = 1.2; // interlineado de Courier New en PowerPoint (medido: 1,13 a 1,2)
export const CHAR_WIDTH_FACTOR = 0.6; // Courier New: cada carácter ocupa exactamente 0,6 del tamaño de letra

// Un cuadro de texto de PowerPoint deja 0,1" a cada lado y 0,05" arriba y abajo
// antes de empezar a escribir: ese espacio no se puede usar.
export const TEXT_INSET_X_IN = 0.1;
export const TEXT_INSET_Y_IN = 0.05;
export const COL_HEIGHT_PT = (COL_HEIGHT_IN - TEXT_INSET_Y_IN * 2) * 72;

export const MAX_FONT_SIZE = 28;
export const MIN_FONT_SIZE = 12;
export const MAX_PAGES_PER_SONG = 3;
/** Alto del espacio entre estrofas, en renglones. */
export const STANZA_GAP = 0.5;

/** Ancho de cada columna según cuántas haya en la hoja. */
export function columnWidthIn(columnsPerPage: number): number {
  return (SLIDE_WIDTH_IN - MARGIN_X_IN * 2 - COL_GAP_IN * (columnsPerPage - 1)) / columnsPerPage;
}

/** Cuántos caracteres de Courier New entran en el ancho de una columna a ese tamaño. */
export function charsPerLineAt(fontSize: number, columnsPerPage = 2): number {
  const widthPt = (columnWidthIn(columnsPerPage) - TEXT_INSET_X_IN * 2) * 72;
  return Math.max(8, Math.floor(widthPt / (fontSize * CHAR_WIDTH_FACTOR)));
}

export function linesPerColumnAt(fontSize: number): number {
  return Math.max(2, Math.floor(COL_HEIGHT_PT / (fontSize * LINE_HEIGHT_FACTOR)));
}

// ---------------------------------------------------------------------------
// De texto a renglones
// ---------------------------------------------------------------------------

type SongLine =
  | { kind: "blank" }
  | { kind: "section"; label: string; chords: string[] }
  | { kind: "text"; lyrics: string; chords: ParsedChord[] };

// "CORO", "Pre coro:", "Puente 2", "Verso II (x2)", "CORO x2"... solos en su renglón.
const SECTION_RE =
  /^[\s/\-*]*((?:intro(?:ducci[oó]n)?|versos?|estrofas?|pre\s*-?\s*(?:coro|chorus)|(?:post|sub)\s*-?\s*coro|coros?|estribillo|refr[aá]n|puente|bridge|chorus|verse|final|outro|ending|interludio|instrumental|solo|tag|vamp)\s*(?:\d{1,2}|[IVX]{1,4})?\s*(?:\([^)]*\)|x\s*\d+|\d+\s*x)?)[\s:.\-]*$/i;

function sectionLabel(text: string): string | null {
  const m = text.match(SECTION_RE);
  return m ? m[1].replace(/([a-z])(\d)/i, "$1 $2").replace(/\s+/g, " ").trim().toUpperCase() : null;
}

/** Lee un renglón del cuerpo y lo deja limpio: sin sangría, con los acordes reales separados de los rótulos. */
function readLine(raw: string): SongLine[] {
  // "[Puente] Cantaré": el rótulo va en su propio renglón.
  const tag = raw.match(/^\s*\[([^\]]+)\](.*)$/);
  const tagLabel = tag && sectionLabel(tag[1]);
  if (tagLabel && tag[2].trim()) {
    return [{ kind: "section", label: tagLabel, chords: [] }, ...readLine(tag[2])];
  }

  const parsed = parseSongLine(raw);
  let lyrics = "";
  let cursor = 0;
  const chords: ParsedChord[] = [];
  for (const c of parsed.chords) {
    lyrics += parsed.lyrics.slice(cursor, c.index);
    cursor = c.index;
    // "[F - E7]" son dos acordes; "[Pre coro]" o "[x2]" no son acordes sino texto.
    const names = c.chord.split(/\s*[-–,|]\s*|\s+/).filter(Boolean);
    if (names.length > 0 && names.every(isChordName)) {
      for (const chord of names) chords.push({ index: lyrics.length, chord });
    } else {
      lyrics += sectionLabel(c.chord) ? c.chord : `(${c.chord})`;
    }
  }
  lyrics += parsed.lyrics.slice(cursor);

  // La sangría del original solo corre la letra: se saca, y los acordes se corren con ella.
  const indent = lyrics.length - lyrics.trimStart().length;
  lyrics = lyrics.trim();
  if (!lyrics && chords.length === 0) return [{ kind: "blank" }];

  const label = sectionLabel(lyrics);
  if (label) return [{ kind: "section", label, chords: chords.map((c) => c.chord) }];
  return [{
    kind: "text",
    lyrics,
    // Un acorde puesto mucho después del final de la letra se arrima a la última palabra.
    chords: chords.map((c) => ({
      ...c,
      index: Math.min(Math.max(0, c.index - indent), lyrics.length + 1),
    })),
  }];
}

type TextLine = { lyrics: string; chords: ParsedChord[] };

/**
 * Ubica los acordes con espacios sobre su sílaba. Si dos acordes no entran uno
 * al lado del otro y el segundo cae al comienzo de una palabra, se separa la
 * letra para que siga alineado; en el medio de una palabra se corre el acorde.
 */
function alignPair({ lyrics, chords }: TextLine): { chordLine: string; lyricLine: string } {
  if (!lyrics) return { chordLine: chords.map((c) => c.chord).join("  "), lyricLine: "" };
  let chordLine = "";
  let lyricLine = lyrics;
  let shift = 0;
  for (const c of chords) {
    const free = chordLine.length > 0 ? chordLine.length + 1 : 0;
    let at = c.index + shift;
    if (at < free) {
      if (at < lyricLine.length && lyricLine[at - 1] === " ") {
        lyricLine = lyricLine.slice(0, at) + " ".repeat(free - at) + lyricLine.slice(at);
        shift += free - at;
      }
      at = free;
    }
    chordLine = chordLine.padEnd(at) + c.chord;
  }
  return { chordLine, lyricLine };
}

function lineWidth(line: TextLine): number {
  const { chordLine, lyricLine } = alignPair(line);
  return Math.max(chordLine.length, lyricLine.length);
}

/** Parte en dos en `at`; el acorde que cae justo en el corte va con la palabra que sigue. */
function cutAt(line: TextLine, at: number): [TextLine, TextLine] {
  const rest = line.lyrics.slice(at);
  const skipped = rest.length - rest.trimStart().length;
  return [
    { lyrics: line.lyrics.slice(0, at).trimEnd(), chords: line.chords.filter((c) => c.index < at) },
    {
      lyrics: rest.trimStart(),
      chords: line.chords
        .filter((c) => c.index >= at)
        .map((c) => ({ ...c, index: Math.max(0, c.index - at - skipped) })),
    },
  ];
}

/**
 * Parte un renglón que no entra en `max` caracteres (contando también los
 * acordes), en la menor cantidad de pedazos parejos y, si se puede, después de
 * una coma o un punto. Nunca corta una palabra salvo que sola ya no entre.
 */
function splitLine(line: TextLine, max: number): TextLine[] {
  const width = lineWidth(line);
  if (width <= max) return [line];
  const { lyrics, chords } = line;

  if (!lyrics) {
    const rows: TextLine[] = [];
    let row: ParsedChord[] = [];
    for (const c of chords) {
      if (row.length > 0 && lineWidth({ lyrics, chords: [...row, c] }) > max) {
        rows.push({ lyrics, chords: row });
        row = [];
      }
      row.push(c);
    }
    return [...rows, { lyrics, chords: row }];
  }

  const ideal = lyrics.length / Math.ceil(width / max);
  let best = -1;
  let bestCost = Infinity;
  for (let i = 1; i < lyrics.length; i++) {
    if (lyrics[i] !== " " || lyrics[i - 1] === " ") continue;
    const tooLong = i > max ? 1000 + i : 0;
    const punctuation = /[,.;:!?)]/.test(lyrics[i - 1]) ? 6 : 0;
    const cost = Math.abs(i - ideal) - punctuation + tooLong;
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  if (best === -1) {
    // Una sola palabra: si lo que sobra son acordes, van en su propio renglón.
    if (lyrics.length <= max) {
      const inside = chords.filter((c) => c.index < lyrics.length);
      const after = chords.filter((c) => c.index >= lyrics.length);
      if (after.length === 0 || lineWidth({ lyrics, chords: inside }) > max) return [line];
      return [{ lyrics, chords: inside }, ...splitLine({ lyrics: "", chords: after }, max)];
    }
    best = max;
  }
  const [first, second] = cutAt(line, best);
  return [...splitLine(first, max), ...splitLine(second, max)];
}

// ---------------------------------------------------------------------------
// De renglones a bloques y estrofas
// ---------------------------------------------------------------------------

/** Lo que nunca se separa al paginar: un acorde con su letra, o un rótulo con lo que sigue. */
type Block = Run[];
type Stanza = Block[];

const run = (text: string, color: string, breakLine = true): Run => ({
  text,
  options: { color, breakLine, bold: true },
});

export function lineCount(runs: Run[]): number {
  return runs.reduce((n, r) => n + (r.gap ? STANZA_GAP : r.options.breakLine ? 1 : 0), 0);
}

function textBlock(line: TextLine): Block {
  const { chordLine, lyricLine } = alignPair(line);
  const block: Block = [];
  if (chordLine) block.push(run(chordLine, CHORD_COLOR));
  if (lyricLine) block.push(run(lyricLine, LYRIC_COLOR));
  return block;
}

function sectionBlock(label: string, chords: string[], max: number): Block {
  if (chords.length === 0) return [run(label, SECTION_COLOR)];
  const inline = chords.join("  ");
  if (label.length + 2 + inline.length <= max) {
    return [run(`${label}  `, SECTION_COLOR, false), run(inline, CHORD_COLOR)];
  }
  const rows = splitLine({ lyrics: "", chords: chords.map((chord) => ({ index: 0, chord })) }, max);
  return [run(label, SECTION_COLOR), ...rows.flatMap(textBlock)];
}

type Parsed = { lines: SongLine[]; textLines: number };

function parseBody(body: string, semitones: number, originalKey?: string): Parsed {
  // Con el tono original, los tonos bemol se escriben con bemoles (Bb, Eb, Ab).
  const flats = originalKey ? prefersFlats(originalKey, semitones) : undefined;
  const named = (chord: string) => transposeChord(toEnglishNotation(chord), semitones, flats);
  const lines = normalizePlainChordLines(body)
    .flatMap(readLine)
    .map((l): SongLine => {
      if (l.kind === "section") return { ...l, chords: l.chords.map(named) };
      if (l.kind === "text") return { ...l, chords: l.chords.map((c) => ({ ...c, chord: named(c.chord) })) };
      return l;
    });
  return { lines, textLines: Math.max(1, lines.filter((l) => l.kind === "text").length) };
}

/** Arma las estrofas cortando los renglones a `max` caracteres. `splits` = cuántos cortes hicieron falta. */
function buildStanzas(lines: SongLine[], max: number): { stanzas: Stanza[]; splits: number } {
  const stanzas: Stanza[] = [];
  let current: Stanza = [];
  const heading: Block = []; // rótulo que espera a su primer renglón
  let splits = 0;
  const close = () => {
    if (current.length > 0) stanzas.push(current);
    current = [];
  };
  for (const line of lines) {
    if (line.kind === "blank") {
      // Un renglón vacío entre "CORO" y su letra no los separa.
      close();
    } else if (line.kind === "section") {
      close();
      const block = sectionBlock(line.label, line.chords, max);
      if (line.chords.length > 0) current.push([...heading.splice(0), ...block]);
      else heading.push(...block);
    } else {
      const pieces = splitLine(line, max);
      splits += pieces.length - 1;
      for (const piece of pieces) current.push([...heading.splice(0), ...textBlock(piece)]);
    }
  }
  if (heading.length > 0) current.push(heading.splice(0));
  close();
  return { stanzas, splits };
}

/** Todos los renglones de una canción, sin paginar (para comprobar que no se pierda nada). */
export function buildRuns(body: string, semitones: number, maxChars = 48, originalKey?: string): Run[] {
  return buildStanzas(parseBody(body, semitones, originalKey).lines, maxChars).stanzas.flat(2);
}

// ---------------------------------------------------------------------------
// De estrofas a columnas
// ---------------------------------------------------------------------------

/**
 * Reparte las estrofas en columnas de `capacity` renglones. Con `keepWhole`,
 * una estrofa que no entra en lo que queda pasa entera a la columna siguiente;
 * si no, se parte (nunca dejando un solo renglón de un lado). `broken` = cuántas
 * quedaron partidas.
 */
function fillColumns(
  stanzas: Stanza[],
  capacity: number,
  keepWhole: boolean
): { columns: Run[][]; broken: number } {
  const columns: Run[][] = [];
  let column: Run[] = [];
  let broken = 0;
  const next = () => {
    if (column.length > 0) columns.push(column);
    column = [];
  };
  const room = () => capacity - (column.length > 0 ? lineCount(column) + STANZA_GAP : 0);
  const add = (blocks: Stanza) => {
    if (column.length > 0) {
      column.push({ text: " ", options: { color: LYRIC_COLOR, breakLine: true }, gap: true });
    }
    column.push(...blocks.flat());
  };

  for (const stanza of stanzas) {
    const height = lineCount(stanza.flat());
    if (height > room() && keepWhole && height <= capacity) next();
    let rest = stanza;
    while (rest.length > 0) {
      let fit = 0;
      for (let used = 0; fit < rest.length; fit++) {
        used += lineCount(rest[fit]);
        if (used > room()) break;
      }
      if (fit < rest.length) {
        if (rest.length - fit === 1 && fit >= 3) fit--;
        if (fit <= 1 && column.length > 0) {
          next();
          continue;
        }
        fit = Math.max(1, fit); // un bloque más alto que la columna va solo igual
        broken++;
      }
      add(rest.slice(0, fit));
      rest = rest.slice(fit);
      if (rest.length > 0) next();
    }
  }
  next();
  return { columns: columns.length > 0 ? columns : [[]], broken };
}

export type SongPage = { columns: Run[][]; index: number; count: number };
export type SongLayout = {
  fontSize: number;
  columnsPerPage: 1 | 2;
  /** Largo máximo (en caracteres) con el que se cortaron los renglones. */
  maxChars: number;
  pages: SongPage[];
};

// Cuánto tamaño de letra (en puntos) vale la pena resignar para evitar cada cosa.
const PAGE_COST = 5;
const SPLIT_COST = 14; // si se cortaran todos los renglones
const BROKEN_STANZA_COST = 3;
const ONE_COLUMN_COST = 1;
const SMALL_FONT = 18; // por debajo cuesta leer desde lejos: cada punto vale doble
// Los powers del equipo llevan cada canción entera en una hoja, aunque la letra quede chica.
// Mientras la letra no baje de este tamaño, siempre gana la opción con menos hojas.
const READABLE_FONT = 16;

/**
 * Arma las hojas de una canción. Prueba todos los tamaños de letra, en una y
 * dos columnas. Primero busca la menor cantidad de hojas con letra legible
 * (READABLE_FONT o más): una canción no se parte si entra entera. Entre las
 * opciones con esa cantidad de hojas elige la mejor: letra grande, sin cortar
 * versos y sin partir estrofas. Solo si no hay forma legible se achica la letra.
 */
export function paginateSong(body: string, semitones: number, originalKey?: string): SongLayout {
  const { lines, textLines } = parseBody(body, semitones, originalKey);
  type Candidate = { score: number; pages: number; layout: Omit<SongLayout, "pages">; columns: Run[][] };
  let best: Candidate | null = null; // por puntaje, como último recurso
  let readable: Candidate | null = null; // menos hojas con letra legible
  for (const columnsPerPage of [2, 1] as const) {
    for (let fontSize = MAX_FONT_SIZE; fontSize >= MIN_FONT_SIZE; fontSize--) {
      const maxChars = charsPerLineAt(fontSize, columnsPerPage);
      const { stanzas, splits } = buildStanzas(lines, maxChars);
      for (const keepWhole of [true, false]) {
        const { columns, broken } = fillColumns(stanzas, linesPerColumnAt(fontSize), keepWhole);
        const pages = Math.ceil(columns.length / columnsPerPage);
        const quality =
          fontSize -
          SPLIT_COST * Math.min(1, splits / textLines) -
          BROKEN_STANZA_COST * broken -
          (columnsPerPage === 1 ? ONE_COLUMN_COST : 0);
        const score =
          quality -
          Math.max(0, SMALL_FONT - fontSize) -
          PAGE_COST * (pages - 1) -
          (pages > MAX_PAGES_PER_SONG ? 100 * (pages - MAX_PAGES_PER_SONG) : 0);
        const layout = { fontSize, columnsPerPage, maxChars };
        if (!best || score > best.score) best = { score, pages, layout, columns };
        if (
          fontSize >= READABLE_FONT &&
          pages <= MAX_PAGES_PER_SONG &&
          (!readable || pages < readable.pages || (pages === readable.pages && score > readable.score))
        ) {
          readable = { score, pages, layout, columns };
        }
      }
    }
  }
  const { layout, columns } = (readable ?? best)!;
  const count = Math.ceil(columns.length / layout.columnsPerPage);
  return {
    ...layout,
    pages: Array.from({ length: count }, (_, index) => ({
      columns: columns.slice(index * layout.columnsPerPage, (index + 1) * layout.columnsPerPage),
      index,
      count,
    })),
  };
}

/**
 * Nombre de archivo para la descarga del PPTX. Devuelve el nombre ASCII de
 * respaldo (`filename="..."`, sin tildes: "Adoración" => "Adoracion") y el
 * nombre completo con tildes y ñ para `filename*=UTF-8''...` (RFC 5987).
 * Solo se sacan los caracteres que los sistemas de archivos no admiten.
 */
export function pptxFileNames(title: string): { ascii: string; unicode: string } {
  const unicode =
    title
      .normalize("NFC")
      .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100)
      // Cortar a los 100 puede partir un emoji al medio; un surrogate suelto hace
      // fallar encodeURIComponent (URIError) y el export devolvería 500.
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
      .trim() || "power";
  const ascii =
    unicode
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9 _.()-]/g, "")
      .replace(/\s+/g, " ")
      .trim() || "power";
  return { ascii: `${ascii}.pptx`, unicode: `${unicode}.pptx` };
}

/** Valor del header Content-Disposition para descargar el PPTX (con respaldo ASCII y filename* UTF-8). */
export function pptxContentDisposition(title: string): string {
  const { ascii, unicode } = pptxFileNames(title);
  // encodeURIComponent deja pasar ' ( ) *, que RFC 5987 no permite sin escapar.
  const encoded = encodeURIComponent(unicode).replace(
    /['()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
