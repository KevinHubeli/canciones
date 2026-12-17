import { displayChord } from "@/lib/chords";
import { mergeEntries } from "@/lib/dividers";
import { paginateSong, type Run } from "@/lib/pptx-layout";
import { getSongsByIds } from "@/lib/songs";
import type { Setlist } from "@/lib/setlists";

export type DividerSlide = { kind: "divider"; name: string };
export type SongSlide = {
  kind: "song";
  title: string;
  columns: Run[][];
  index: number;
  count: number;
  fontSize: number;
  columnsPerPage: 1 | 2;
  /** Tono en el que se toca (ya transpuesto). */
  keyLabel: string;
};
export type Slide = DividerSlide | SongSlide;

/** Lo que va arriba a la derecha de cada hoja: "Tono G · 1/2". */
export function songSlideInfo(slide: SongSlide): string {
  const tone = slide.keyLabel ? `Tono ${slide.keyLabel}` : "";
  return [tone, slide.count > 1 ? `${slide.index + 1}/${slide.count}` : ""].filter(Boolean).join(" · ");
}

/** Las hojas de una canción sola. */
export function songSlides(
  song: { title: string; body: string; originalKey: string },
  semitones: number
): SongSlide[] {
  const { fontSize, columnsPerPage, pages } = paginateSong(song.body, semitones, song.originalKey);
  const keyLabel = displayChord(song.originalKey, semitones, "en", song.originalKey);
  return pages.map((page) => ({
    kind: "song",
    title: song.title,
    keyLabel,
    fontSize,
    columnsPerPage,
    ...page,
  }));
}

/**
 * Las diapositivas de un power, en orden: un divisor es una diapositiva
 * propia y cada canción ocupa una o más hojas. Lo usan tanto el export a
 * PowerPoint como la vista previa, así los dos siempre muestran lo mismo.
 */
export async function buildSlides(setlist: Setlist): Promise<Slide[]> {
  // Una sola consulta para todas las letras (y sin las canciones en la papelera).
  const found = await getSongsByIds(setlist.songs.map((s) => s.id));
  const byId = new Map(found.map((s) => [s.id, s]));
  const entries = mergeEntries(
    setlist.songs.map((s) => ({
      // Un valor corrupto en el jsonb (texto, NaN) no tiene que ensuciar los acordes.
      semitones: Number.isFinite(s.semitones) ? Math.round(s.semitones) : 0,
      song: byId.get(s.id),
    })),
    setlist.dividers
  );

  const slides: Slide[] = [];
  for (const entry of entries) {
    if (entry.kind === "divider") {
      slides.push({ kind: "divider", name: entry.name });
      continue;
    }
    const { song, semitones } = entry.song;
    if (!song) continue;
    slides.push(...songSlides(song, semitones));
  }
  return slides;
}
