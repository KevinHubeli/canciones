import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSong } from "@/lib/songs";
import SongViewer from "@/components/SongViewer";
import { decodeDividers } from "@/lib/dividers";
import { UUID_RE } from "@/lib/validation";

// generateMetadata y la página piden la misma canción: con cache() se lee una sola vez por pedido.
// Un error de la base NO se disfraza de "no existe": sube al error.tsx (y el service worker, al
// ver un 500, conserva la copia guardada en vez de reemplazarla por un 404).
const loadSong = cache((id: string) => getSong(id));

type SearchParams = Record<string, string | string[] | undefined>;

// Un parámetro repetido (?set=a&set=b) llega como lista: se toma el primero.
function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

// Cantidad máxima de canciones de un power que se aceptan por la URL.
const MAX_SET_SONGS = 120;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  if (!UUID_RE.test(id)) return { title: "Canción no encontrada" };
  const song = await loadSong(id).catch(() => undefined);
  if (song === undefined) return { title: "Canción" };
  if (!song) return { title: "Canción no encontrada" };
  const description = `${song.artist} · Tono ${song.originalKey}`;
  return {
    title: `${song.title} — ${song.artist}`,
    description,
    openGraph: { title: song.title, description },
  };
}

export default async function SongPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const sp = await searchParams;
  const song = await loadSong(id);
  if (!song) notFound();

  // Todo lo que viene en la URL se valida: un link armado a mano o cortado no tiene que
  // romper el visor (índice fuera de rango, tonos que no son números, ids que no existen).
  const rawSet = first(sp.set);
  const ids = rawSet
    ? rawSet.split(",").filter((s) => UUID_RE.test(s)).slice(0, MAX_SET_SONGS)
    : [];
  const rawIndex = first(sp.i);
  const parsedIndex = rawIndex !== undefined && rawIndex.trim() !== "" ? Number(rawIndex) : NaN;
  const inPower =
    ids.length > 0 && Number.isInteger(parsedIndex) && parsedIndex >= 0 && parsedIndex < ids.length;
  const setIds = inPower ? ids : undefined;
  const index = inPower ? parsedIndex : undefined;

  const rawTones = first(sp.t);
  const setSemitones = rawTones
    ? rawTones.split(",").map((n) => {
        const v = Math.trunc(Number(n));
        return Number.isFinite(v) ? Math.max(-11, Math.min(11, v)) : 0;
      })
    : undefined;
  const initialSemitones =
    setSemitones && index !== undefined ? setSemitones[index] : undefined;

  const powerId = first(sp.p);

  const setDividers = decodeDividers(first(sp.d), setIds?.length ?? 0);

  return (
    <SongViewer
      song={song}
      powerId={inPower && powerId && UUID_RE.test(powerId) ? powerId : undefined}
      setIds={setIds}
      setSemitones={setSemitones}
      index={index}
      setDividers={setDividers}
      showDividerIntro={first(sp.s) === "1"}
      initialSemitones={initialSemitones}
    />
  );
}
