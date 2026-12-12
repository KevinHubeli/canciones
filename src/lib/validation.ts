export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export const BPM_MIN = 30;
export const BPM_MAX = 300;
export const NOTES_MAX = 2000;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Número entero de un query param (limit, offset): si no es un número finito
 * usa `fallback`, los decimales se redondean hacia abajo y se acota a [min, max].
 */
export function parseIntParam(
  raw: string | null | undefined,
  opts: { fallback: number; min: number; max: number }
): number {
  const n = raw === null || raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  if (!Number.isFinite(n)) return opts.fallback;
  return Math.min(opts.max, Math.max(opts.min, Math.floor(n)));
}

/** Tempo: entero entre 30 y 300, o null (sin tempo). */
export function parseBpm(input: unknown): Parsed<number | null> {
  if (input === null || input === undefined || input === "") return { ok: true, value: null };
  const n = typeof input === "string" && input.trim() !== "" ? Number(input) : input;
  if (typeof n !== "number" || !Number.isInteger(n) || n < BPM_MIN || n > BPM_MAX) {
    return { ok: false, error: `El tempo tiene que ser un número entero entre ${BPM_MIN} y ${BPM_MAX}.` };
  }
  return { ok: true, value: n };
}

/** Notas libres: hasta 2000 caracteres; vacío => null. */
export function parseNotes(input: unknown): Parsed<string | null> {
  if (input === null || input === undefined) return { ok: true, value: null };
  if (typeof input !== "string") return { ok: false, error: "Las notas tienen que ser texto." };
  const text = input.trim();
  if (text.length > NOTES_MAX) {
    return { ok: false, error: `Las notas pueden tener hasta ${NOTES_MAX} caracteres.` };
  }
  return { ok: true, value: text || null };
}

/** true si es una fecha real con formato YYYY-MM-DD (rechaza 2026-02-30, por ejemplo). */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** Fecha del culto: "YYYY-MM-DD" válida, o null (sin fecha). */
export function parseServiceDate(input: unknown): Parsed<string | null> {
  if (input === null || input === undefined || input === "") return { ok: true, value: null };
  if (!isValidDateString(input)) {
    return { ok: false, error: "La fecha no es válida (formato AAAA-MM-DD)." };
  }
  return { ok: true, value: input };
}

/** Timestamp ISO válido (lo que sale de Date#toISOString). */
export function isIsoDateTime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(value) &&
    Number.isFinite(new Date(value).getTime())
  );
}

// ---------------------------------------------------------------------------
// Largos máximos de los textos que escribe el admin
// ---------------------------------------------------------------------------

export const SONG_TITLE_MAX = 200;
export const SONG_ARTIST_MAX = 200;
export const SONG_CATEGORY_MAX = 100;
export const SONG_KEY_MAX = 12;
export const SONG_BODY_MAX = 100_000;
export const SETLIST_TITLE_MAX = 200;
export const SETLIST_MAX_SONGS = 200;
export const SETLIST_MAX_DIVIDERS = 100;
/** La app transpone entre -11 y +11 semitonos (FabMenu / SetlistBuilder). */
export const TRANSPOSE_MIN = -11;
export const TRANSPOSE_MAX = 11;

/** Error en español si `value` (ya sin espacios de los bordes) pasa de `max` caracteres, o null. */
export function tooLong(label: string, value: string, max: number): string | null {
  return value.trim().length > max
    ? `${label} puede tener hasta ${max.toLocaleString("es-AR")} caracteres.`
    : null;
}

export type SongTextFields = {
  title?: unknown;
  artist?: unknown;
  originalKey?: unknown;
  category?: unknown;
  body?: unknown;
};

/** Primer error de largo entre los textos de una canción (solo mira los que son texto). */
export function checkSongTextLengths(f: SongTextFields): string | null {
  const checks: [string, unknown, number][] = [
    ["El título", f.title, SONG_TITLE_MAX],
    ["El artista", f.artist, SONG_ARTIST_MAX],
    ["El tono", f.originalKey, SONG_KEY_MAX],
    ["La categoría", f.category, SONG_CATEGORY_MAX],
    ["La letra", f.body, SONG_BODY_MAX],
  ];
  for (const [label, value, max] of checks) {
    if (typeof value === "string") {
      const err = tooLong(label, value, max);
      if (err) return err;
    }
  }
  return null;
}

/** Nombre de un power: obligatorio y de hasta 200 caracteres. */
export function parseSetlistTitle(input: unknown): Parsed<string> {
  if (typeof input !== "string" || !input.trim()) {
    return { ok: false, error: "Falta el nombre del power." };
  }
  const err = tooLong("El nombre del power", input, SETLIST_TITLE_MAX);
  return err ? { ok: false, error: err } : { ok: true, value: input.trim() };
}

/**
 * Ids de canciones de un power: solo uuids (si no, Postgres tira error), sin
 * repetir y hasta 200. Si no es una lista es un error.
 */
export function parseSongIds(input: unknown): Parsed<string[]> {
  if (!Array.isArray(input)) {
    return { ok: false, error: "La lista de canciones no es válida." };
  }
  const ids = [...new Set(input.filter((id): id is string => isUuid(id)))];
  if (ids.length > SETLIST_MAX_SONGS) {
    return { ok: false, error: `Un power puede tener hasta ${SETLIST_MAX_SONGS} canciones.` };
  }
  return { ok: true, value: ids };
}

/**
 * Semitonos por canción: solo claves uuid, valores enteros acotados a -11..11
 * (el mismo rango que usa la app; los acordes se transponen módulo 12, así que
 * no se pierde nada). Si se pasa `songIds`, también se descartan las canciones
 * que no están en el power.
 */
export function parseTranspose(input: unknown, songIds?: readonly string[]): Record<string, number> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const allowed = songIds ? new Set(songIds) : null;
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!isUuid(key) || (allowed && !allowed.has(key))) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    out[key] = Math.max(TRANSPOSE_MIN, Math.min(TRANSPOSE_MAX, Math.round(value)));
  }
  return out;
}

/** ¿Las dos tablas de semitonos tienen exactamente lo mismo? */
export function sameTranspose(a: Record<string, number>, b: Record<string, number>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}
