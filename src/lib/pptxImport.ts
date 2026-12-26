import { DIVIDER_NAMES, type DividerName, type SetlistDivider } from "@/lib/dividers";
import { SONG_TAGS, type SongTag } from "@/lib/tags";

/**
 * Lee un PowerPoint ya armado (los que el equipo hacía a mano, o uno exportado
 * por esta app) y lo convierte en canciones con el formato de la app: acordes
 * entre corchetes dentro de la letra.
 *
 * En esos powers los acordes van en un renglón aparte, arriba de la letra,
 * alineados con espacios y con letra de ancho variable. Por eso la posición de
 * cada acorde se saca midiendo el ancho real del texto (`measure`), no contando
 * caracteres.
 */

export type PptxRun = { text: string; size?: number; bold?: boolean; font?: string; color?: string };
export type PptxBox = { x: number; y: number; lines: PptxRun[][] };
export type PptxSlide = { boxes: PptxBox[]; hidden: boolean };

/** Ancho de `text` en la fuente dada, con tamaño 1 (o sea, en "em"). */
export type MeasureText = (text: string, font: string | undefined, bold: boolean) => number;

// ---------------------------------------------------------------------------
// XML de la diapositiva
// ---------------------------------------------------------------------------

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

function runText(xml: string): string {
  let text = "";
  for (const m of xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)) text += decodeXml(m[1]);
  return text;
}

function parseRun(xml: string): PptxRun {
  const run: PptxRun = { text: runText(xml) };
  const rPr = xml.match(/<a:rPr\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:rPr>)/);
  if (!rPr) return run;
  const attrs = rPr[1];
  const inner = rPr[2] ?? "";
  const size = attrs.match(/\bsz="(\d+)"/);
  if (size) run.size = Number(size[1]) / 100;
  const bold = attrs.match(/\bb="([^"]*)"/);
  if (bold) run.bold = bold[1] === "1" || bold[1] === "true";
  const font = inner.match(/<a:latin\b[^>]*\btypeface="([^"]*)"/);
  if (font) run.font = decodeXml(font[1]);
  const fill = inner.match(/<a:solidFill>([\s\S]*?)<\/a:solidFill>/);
  if (fill) {
    const rgb = fill[1].match(/<a:srgbClr\b[^>]*\bval="([0-9a-fA-F]{6})"/);
    run.color = rgb ? rgb[1].toUpperCase() : "scheme";
  }
  return run;
}

/** Cajas de texto de una diapositiva, con sus renglones y el formato de cada tramo. */
export function parseSlideXml(xml: string): PptxSlide {
  const hidden = /<p:sld\b[^>]*\bshow="(?:0|false)"/.test(xml);
  const boxes: PptxBox[] = [];
  for (const sp of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) {
    const body = sp[1].match(/<p:txBody>([\s\S]*?)<\/p:txBody>/);
    if (!body) continue;
    const off = sp[1].match(/<a:off\b[^>]*\bx="(-?\d+)"[^>]*\by="(-?\d+)"/);
    const lines: PptxRun[][] = [];
    for (const p of body[1].matchAll(/<a:p>([\s\S]*?)<\/a:p>|<a:p\/>/g)) {
      let current: PptxRun[] = [];
      const parts = (p[1] ?? "").matchAll(
        /<a:r>([\s\S]*?)<\/a:r>|<a:br\b(?:[^>]*\/>|[\s\S]*?<\/a:br>)|<a:fld\b[\s\S]*?<\/a:fld>/g
      );
      for (const part of parts) {
        if (part[0].startsWith("<a:r>")) current.push(parseRun(part[1]));
        else if (part[0].startsWith("<a:br")) {
          lines.push(current);
          current = [];
        } else current.push({ text: runText(part[0]) });
      }
      lines.push(current);
    }
    if (lines.some((l) => l.some((r) => r.text.trim() !== ""))) {
      boxes.push({ x: off ? Number(off[1]) : 0, y: off ? Number(off[2]) : 0, lines });
    }
  }
  return { boxes, hidden };
}

/** Orden de las diapositivas según presentation.xml y sus relaciones. */
export function slideOrder(presentationXml: string, relsXml: string): string[] {
  const targets = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/\bId="([^"]*)"/);
    const target = m[0].match(/\bTarget="([^"]*)"/);
    if (id && target) targets.set(id[1], target[1]);
  }
  const order: string[] = [];
  for (const m of presentationXml.matchAll(/<p:sldId\b[^>]*\br:id="([^"]*)"/g)) {
    const target = targets.get(m[1]);
    if (target) order.push("ppt/" + target.replace(/^\/?(ppt\/)?/, "").replace(/^\.\.\//, ""));
  }
  return order;
}

export function slideWidthEmu(presentationXml: string): number {
  const m = presentationXml.match(/<p:sldSz\b[^>]*\bcx="(\d+)"/);
  return m ? Number(m[1]) : 12192000;
}

// ---------------------------------------------------------------------------
// Acordes
// ---------------------------------------------------------------------------

const LATIN: Record<string, string> = { do: "C", re: "D", mi: "E", fa: "F", sol: "G", la: "A", si: "B" };
const QUALITY = "((?:maj|min|m|M|dim|aug|sus|add|\\d|[#b]\\d|°|º|\\+)*)";
const LATIN_RE = new RegExp(`^(do|re|mi|fa|sol|la|si)(#|b)?${QUALITY}(?:/(do|re|mi|fa|sol|la|si)(#|b)?)?$`, "i");
const ENGLISH_RE = new RegExp(`^[A-G](#|b)?${QUALITY}(?:/[A-G](#|b)?)?$`);

/** El acorde en notación inglesa (SOL -> G, LAm -> Am), o null si no es un acorde. */
export function chordFromToken(token: string): string | null {
  const t = token.replace(/^[.,;]+|[.,;]+$/g, "");
  if (ENGLISH_RE.test(t)) return t;
  const m = t.match(LATIN_RE);
  if (m && t[0] === t[0].toUpperCase() && t[0] !== t[0].toLowerCase()) {
    let quality = m[3] ?? "";
    if (/^(m|min)$/i.test(quality)) quality = "m";
    let out = LATIN[m[1].toLowerCase()] + (m[2] ?? "") + quality;
    if (m[4]) out += "/" + LATIN[m[4].toLowerCase()] + (m[5] ?? "");
    return out;
  }
  return null;
}

type Token = { start: number; raw: string; chord: string | null; pre: string; post: string };

// Barras de repetición, "x2", "(2x)": acompañan a los acordes pero no son letra.
const MARK_RE = /^(?:[/|:\-–—.,*]+|\(?[xX]\s*\d+\)?|\(?\d+\s*[xX]\)?|\(\d+\)|\(|\))$/;

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(/[^\s\-–—]+|[\-–—]+/g)) {
    const raw = m[0];
    const parts = raw.match(/^([/|:(\[]*)(.*?)([/|:)\].,]*)$/)!;
    const chord = parts[2] ? chordFromToken(parts[2]) : null;
    out.push({ start: m.index + (chord ? parts[1].length : 0), raw, chord, pre: parts[1], post: parts[3] });
  }
  return out;
}

const RED_RE = /^(FF0|C00000|E4002B)/;

function redness(runs: PptxRun[]): number {
  let total = 0;
  let red = 0;
  for (const r of runs) {
    const n = r.text.replace(/ /g, "").length;
    total += n;
    if (r.color && RED_RE.test(r.color)) red += n;
  }
  return total ? red / total : 0;
}

const cleanText = (runs: PptxRun[]) =>
  runs
    .map((r) => r.text)
    .join("")
    .replace(/\t/g, "    ")
    .replace(/\u00a0/g, " ");

// Palabras que también son notas: solas en un renglón pueden ser letra ("La", "Mi", "A").
const AMBIGUOUS_RE = /^(A|E|Do|Re|Mi|Fa|Sol|La|Si|DO|RE|MI|FA|SOL|LA|SI)$/;
const LABEL_WITH_CHORDS_RE = /^\s*(?:[A-Z]\.\s+)?\[?([A-Za-zÁÉÍÓÚáéíóúñ ]{3,22}?)(?:\s*\(\w[\w ]*\))?\]?\s*[:：]?\s+(.*)$/;
const LABEL_WORD_RE = /^(intro|interlud|trompet|puente|final|instrumental|outro|piano|bajo|solo)/i;
const SECTION_LABEL_RE = /^\s*[\[(]?(coro|estrofa|verso|puente|pre|bridge|intro|final|estribillo)[^a-z]{0,12}$/i;

type LineKind = "blank" | "chords" | "chords?" | "labelchords" | "text";

function classify(runs: PptxRun[]): { kind: LineKind; text: string } {
  const text = cleanText(runs);
  if (!text.trim()) return { kind: "blank", text };
  const tokens = tokenize(text);
  const chords = tokens.filter((t) => t.chord);
  const other = tokens.filter((t) => !t.chord && !MARK_RE.test(t.raw));
  if (chords.length > 0 && other.length === 0) {
    const sure =
      redness(runs) > 0.5 ||
      chords.length >= 2 ||
      chords.some((t) => !AMBIGUOUS_RE.test(t.chord!) || (t.chord!.length > 1 && !AMBIGUOUS_RE.test(t.raw.replace(/^[.,/|:]+|[.,/|:]+$/g, "")))) ||
      text.startsWith(" ");
    return { kind: sure ? "chords" : "chords?", text };
  }
  const label = text.match(LABEL_WITH_CHORDS_RE);
  if (label && LABEL_WORD_RE.test(label[1].trim())) {
    const rest = tokenize(label[2]);
    if (rest.some((t) => t.chord) && rest.every((t) => t.chord || MARK_RE.test(t.raw))) return { kind: "labelchords", text };
  }
  return { kind: "text", text };
}

/** Texto del renglón y la posición horizontal (en puntos) donde empieza cada carácter. */
function charPositions(runs: PptxRun[], measure: MeasureText): { text: string; pos: number[] } {
  let text = "";
  const pos: number[] = [];
  let x = 0;
  let base: number | undefined;
  for (const run of runs) {
    const t = run.text.replace(/\t/g, "    ").replace(/\u00a0/g, " ");
    if (!t) continue;
    const size = run.size ?? base ?? 1;
    base ??= size;
    for (let i = 0; i < t.length; i++) pos.push(x + measure(t.slice(0, i), run.font, run.bold ?? false) * size);
    x += measure(t, run.font, run.bold ?? false) * size;
    text += t;
  }
  pos.push(x);
  return { text, pos };
}

/** Mete cada acorde del renglón de arriba en la letra, donde cae según el ancho real del texto. */
function bracketLine(chordRuns: PptxRun[], lyricRuns: PptxRun[], measure: MeasureText): string {
  const chords = charPositions(chordRuns, measure);
  const lyrics = charPositions(lyricRuns, measure);
  const text = lyrics.text.trimEnd();
  const lp = lyrics.pos;
  const inserts: { at: number; chord: string }[] = [];
  const tail: string[] = [];
  for (const token of tokenize(chords.text)) {
    if (!token.chord) {
      if (/^\(?[xX]\s*\d+\)?$/.test(token.raw)) tail.push(token.raw);
      continue;
    }
    const x = chords.pos[token.start];
    let i = 0;
    while (i < text.length && lp[i + 1] <= x + 1e-6) i++;
    if (i < text.length && text[i] === " ") {
      let j = i;
      while (j < text.length && text[j] === " ") j++;
      // Cae en un espacio: va al comienzo de la palabra siguiente, si está cerca.
      const charWidth = lp.length > 1 ? lp[1] - lp[0] : 1;
      if (j < text.length && lp[j] - x < 0.6 * charWidth * 3) i = j;
    }
    // "Qu[A]ién" -> "[A]Quién": a una o dos letras del comienzo de la palabra, va al comienzo.
    let wordStart = i;
    while (wordStart > 0 && text[wordStart - 1] !== " ") wordStart--;
    if (i - wordStart > 0 && i - wordStart <= 2 && i < text.length) i = wordStart;
    inserts.push({ at: i, chord: token.chord });
  }
  let out = "";
  let last = 0;
  for (const ins of inserts) {
    const at = Math.max(ins.at, last);
    out += text.slice(last, at) + "[" + ins.chord + "]";
    last = at;
  }
  out += text.slice(last);
  if (tail.length) out += " " + tail.join(" ");
  return out;
}

function chordsOnly(text: string): string {
  const out: string[] = [];
  for (const token of tokenize(text.replace(/\u00a0/g, " ").trim())) {
    if (token.chord) out.push(token.pre + "[" + token.chord + "]" + token.post.replace(/^[.,]+|[.,]+$/g, ""));
    else if (!/^[\-–—,.]+$/.test(token.raw)) out.push(token.raw);
  }
  return out.join(" ");
}

function labelWithChords(text: string): string {
  const first = tokenize(text).find((t) => t.chord)!;
  const idx = text.indexOf(first.raw);
  const label = text.slice(0, idx).trim().replace(/^[\[\]]+|[\[\]]+$/g, "").trim();
  return (label.endsWith(":") ? label : label + ":") + " " + chordsOnly(text.slice(idx));
}

function convertBox(lines: PptxRun[][], measure: MeasureText): { lines: string[]; doubts: number } {
  const kinds = lines.map(classify);
  const out: string[] = [];
  let doubts = 0;
  for (let i = 0; i < lines.length; i++) {
    const { kind, text } = kinds[i];
    if (kind === "blank") out.push("");
    else if (kind === "chords" || kind === "chords?") {
      if (kind === "chords?") doubts++;
      const next = kinds[i + 1];
      if (next?.kind === "text" && !SECTION_LABEL_RE.test(next.text.trim())) {
        out.push(bracketLine(lines[i], lines[i + 1], measure));
        i++;
      } else out.push(chordsOnly(text));
    } else if (kind === "labelchords") out.push(labelWithChords(text));
    else out.push(text.trimEnd());
  }
  return { lines: out, doubts };
}

// ---------------------------------------------------------------------------
// Prolijado del resultado
// ---------------------------------------------------------------------------

const VOWELS = "aeiouáéíóúüAEIOUÁÉÍÓÚÜ";
const isVowel = (c: string) => VOWELS.includes(c);
const isCluster = (two: string) =>
  ["ch", "ll", "rr"].includes(two) || ("lr".includes(two[1]) && "bcdfgptk".includes(two[0]));

/** Un acorde que cayó en medio de una sílaba se corre al comienzo de la sílaba ("not[Em]icias" -> "no[Em]ticias"). */
export function snapChordsToSyllables(line: string): string {
  if (/^\s*(intro|interlud|final|outro|instrumental|puente\s*\d*\s*:)/i.test(line)) return line;
  const parts = line.split(/(\[[^\]]*\])/);
  for (let i = 1; i < parts.length - 1; i += 2) {
    const before = parts[i - 1].match(/\p{L}+$/u)?.[0];
    const after = parts[i + 1].match(/^\p{L}+/u)?.[0];
    if (!before || !after) continue;
    if (isVowel(after[0]) && !isVowel(before[before.length - 1])) {
      let k = before.length >= 2 && isCluster(before.slice(-2).toLowerCase()) ? 2 : 1;
      // Si lo que queda antes no termina una sílaba ("Tr[A]ae"), va al comienzo de la palabra.
      if (before.length > k && !isVowel(before[before.length - k - 1]) && !"nslrmdzxcbp".includes(before[before.length - k - 1].toLowerCase())) {
        if (before.length <= 3) k = before.length;
      }
      parts[i + 1] = parts[i - 1].slice(-k) + parts[i + 1];
      parts[i - 1] = parts[i - 1].slice(0, -k);
    } else if (!isVowel(after[0]) && isVowel(before[before.length - 1]) && after.length >= 2 && !isVowel(after[1])) {
      if (isCluster(after.slice(0, 2).toLowerCase())) continue;
      parts[i - 1] += after[0];
      parts[i + 1] = parts[i + 1].slice(1);
    }
  }
  return parts.join("");
}

function tidyBody(lines: string[]): string {
  const out: string[] = [];
  for (const raw of lines) {
    const line = snapChordsToSyllables(raw.replace(/\]\[/g, "] [").replace(/^\s+/, "").replace(/\s+$/, ""));
    if (line === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(line);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// De diapositivas a canciones
// ---------------------------------------------------------------------------

const SECTION_RE = /^\s*(ALABANZA|ADORACI[OÓ]N|OFRENDA|MINISTRACI[OÓ]N|FINAL)\s*$/i;
const TONE_RE = /^Tono\s+(\S+)(?:\s*·\s*(\d+)\/(\d+))?$|^(\d+)\/(\d+)$/;

function sectionName(text: string): DividerName | null {
  const m = text.match(SECTION_RE);
  if (!m) return null;
  const plain = m[1].toUpperCase().replace("ADORACION", "ADORACIÓN").replace("MINISTRACION", "MINISTRACIÓN");
  return (DIVIDER_NAMES as readonly string[]).includes(plain) ? (plain as DividerName) : null;
}

const SECTION_TAG: Partial<Record<DividerName, SongTag>> = {
  ALABANZA: "Alabanza",
  ADORACIÓN: "Adoración",
  OFRENDA: "Ofrenda",
  MINISTRACIÓN: "Ministración",
};

export type ImportedSlide =
  | { kind: "section"; name: DividerName }
  | { kind: "empty" }
  | { kind: "song"; lines: string[]; doubts: number; title?: string; keyLabel?: string; page?: number };

const boxText = (box: PptxBox) => box.lines.map(cleanText).join("\n").trim();

export function convertSlide(slide: PptxSlide, slideWidth: number, measure: MeasureText): ImportedSlide {
  if (slide.hidden || slide.boxes.length === 0) return { kind: "empty" };
  const all = slide.boxes.map(boxText).join(" ").trim();
  const section = sectionName(all);
  if (section) return { kind: "section", name: section };

  // Hojas exportadas por esta app: arriba va el título y, a la derecha, "Tono G · 1/2".
  let title: string | undefined;
  let keyLabel: string | undefined;
  let page: number | undefined;
  let boxes = slide.boxes;
  const tone = boxes.find((b) => TONE_RE.test(boxText(b)));
  if (tone) {
    const m = boxText(tone).match(TONE_RE)!;
    keyLabel = m[1];
    page = Number(m[2] ?? m[4] ?? 1);
    boxes = boxes.filter((b) => b !== tone);
  }
  const top = [...boxes].sort((a, b) => a.y - b.y)[0];
  if (tone && top && boxes.length > 1 && top.lines.length === 1 && !/\[|\]/.test(boxText(top))) {
    title = boxText(top);
    boxes = boxes.filter((b) => b !== top);
  }

  // Dos columnas: primero la de la izquierda entera, después la de la derecha.
  const ordered = [...boxes].sort((a, b) => Number(a.x > slideWidth * 0.42) - Number(b.x > slideWidth * 0.42) || a.y - b.y);
  const lines: string[] = [];
  let doubts = 0;
  for (const box of ordered) {
    const converted = convertBox(box.lines, measure);
    lines.push(...converted.lines, "");
    doubts += converted.doubts;
  }
  if (!lines.some((l) => l.trim() !== "")) return { kind: "empty" };
  return { kind: "song", lines, doubts, title, keyLabel, page };
}

export type SongDraft = {
  title: string;
  artist: string;
  originalKey: string;
  tags: SongTag[];
  body: string;
  /** Renglones donde no quedó claro si era un acorde o una palabra. */
  doubts: number;
  /** Diapositivas del power de las que salió (empezando en 1). */
  slides: number[];
};

export type PowerDraft = { songs: SongDraft[]; dividers: SetlistDivider[]; skipped: number };

const stripChords = (line: string) => line.replace(/\[[^\]]*\]/g, "");

function sentenceCase(text: string): string {
  const lower = text.toLowerCase();
  return lower.replace(/\p{L}/u, (c) => c.toUpperCase());
}

/** Título tentativo: el primer verso de la canción, sin acordes ni barras de repetición. */
export function guessTitle(body: string): string {
  for (const line of body.split("\n")) {
    const text = stripChords(line)
      .replace(/^[\s/|:(\d)xX.]+|[\s/|:.,;]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (text.length < 4 || /:$/.test(stripChords(line).trim()) || SECTION_LABEL_RE.test(text)) continue;
    const short = text.length > 45 ? text.slice(0, 45).replace(/\s+\S*$/, "") : text;
    return text === text.toUpperCase() ? sentenceCase(short) : short;
  }
  return "Sin título";
}

/** Tono tentativo: el primer acorde de la canción (solo la nota y si es menor). */
export function guessKey(body: string): string {
  const first = body.match(/\[([A-G][#b]?)(m(?!aj))?/);
  return first ? first[1] + (first[2] ?? "") : "C";
}

export function buildPowerDraft(slides: ImportedSlide[]): PowerDraft {
  const songs: SongDraft[] = [];
  const dividers: SetlistDivider[] = [];
  let section: DividerName | undefined;
  let skipped = 0;
  // Canción exportada por la app que sigue en la hoja siguiente ("2/2").
  let open: { title: string; lines: string[] } | null = null;
  const bodies: string[][] = [];

  slides.forEach((slide, i) => {
    if (slide.kind === "empty") {
      skipped++;
      return;
    }
    if (slide.kind === "section") {
      section = slide.name;
      dividers.push({ name: slide.name, position: songs.length });
      open = null;
      return;
    }
    if (open && slide.title === open.title && (slide.page ?? 1) > 1) {
      open.lines.push("", ...slide.lines);
      const last = songs[songs.length - 1];
      last.slides.push(i + 1);
      last.doubts += slide.doubts;
      return;
    }
    const lines = [...slide.lines];
    bodies.push(lines);
    open = slide.title ? { title: slide.title, lines } : null;
    const tag = section ? SECTION_TAG[section] : undefined;
    songs.push({
      title: slide.title ? sentenceCase(slide.title) : "",
      artist: "Desconocido",
      originalKey: slide.keyLabel ?? "",
      tags: tag && (SONG_TAGS as readonly string[]).includes(tag) ? [tag] : [],
      body: "",
      doubts: slide.doubts,
      slides: [i + 1],
    });
  });

  songs.forEach((song, i) => {
    song.body = tidyBody(bodies[i]);
    if (!song.title) song.title = guessTitle(song.body);
    if (!song.originalKey) song.originalKey = guessKey(song.body);
  });
  return { songs, dividers, skipped };
}

/** Une una canción con la anterior (una canción repartida en dos hojas) y corre los divisores. */
export function mergeWithPrevious(draft: PowerDraft, index: number): PowerDraft {
  if (index <= 0 || index >= draft.songs.length) return draft;
  const prev = draft.songs[index - 1];
  const cur = draft.songs[index];
  const merged: SongDraft = {
    ...prev,
    body: prev.body + "\n\n" + cur.body,
    doubts: prev.doubts + cur.doubts,
    slides: [...prev.slides, ...cur.slides],
    tags: prev.tags.length ? prev.tags : cur.tags,
  };
  return {
    ...draft,
    songs: [...draft.songs.slice(0, index - 1), merged, ...draft.songs.slice(index + 1)],
    dividers: draft.dividers.map((d) => (d.position >= index ? { ...d, position: d.position - 1 } : d)),
  };
}

/** Saca una canción del borrador (una hoja que no era una canción) y corre los divisores. */
export function removeSong(draft: PowerDraft, index: number): PowerDraft {
  return {
    ...draft,
    songs: draft.songs.filter((_, i) => i !== index),
    dividers: draft.dividers.map((d) => (d.position > index ? { ...d, position: d.position - 1 } : d)),
  };
}
