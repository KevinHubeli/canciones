"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  buildPowerDraft,
  convertSlide,
  mergeWithPrevious,
  parseSlideXml,
  removeSong,
  slideOrder,
  slideWidthEmu,
  type PowerDraft,
  type SongDraft,
} from "@/lib/pptxImport";
import { measurePptxText } from "@/lib/pptxFontWidths";
import { lyricsSimilarity } from "@/lib/text";
import { SONG_TAGS, type SongTag } from "@/lib/tags";

const inputClass =
  "w-full rounded-2xl border border-plum bg-night/50 px-4 py-2.5 text-sm text-mist placeholder:text-lilac-light/70 focus:outline-none focus:ring-2 focus:ring-accent";

// Letras así de parecidas se toman como la misma canción (ver lyricsSimilarity).
const SAME_SONG = 0.7;
const MAX_FILE_MB = 80;
// El archivo original se guarda junto al power solo si no pasa este peso (límite del servidor).
const ORIGINAL_MAX_MB = 4;

type Existing = { id: string; title: string; artist: string };

/** Una canción del borrador, más lo que se decide en pantalla. */
type Row = SongDraft & {
  key: number;
  /** Canción ya cargada con la misma letra, si hay. */
  match?: Existing;
  /** Usar la que ya está cargada en vez de crear una nueva. */
  useExisting: boolean;
  /** Id de la canción ya creada en un intento anterior de guardar. */
  savedId?: string;
};

async function readPower(file: File): Promise<PowerDraft> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const presentation = await zip.file("ppt/presentation.xml")?.async("string");
  const rels = await zip.file("ppt/_rels/presentation.xml.rels")?.async("string");
  if (!presentation || !rels) throw new Error("not-pptx");
  const width = slideWidthEmu(presentation);
  const slides = [];
  for (const path of slideOrder(presentation, rels)) {
    const xml = await zip.file(path)?.async("string");
    slides.push(xml ? convertSlide(parseSlideXml(xml), width, measurePptxText) : ({ kind: "empty" } as const));
  }
  return buildPowerDraft(slides);
}

export default function PowerImport() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [dividers, setDividers] = useState<PowerDraft["dividers"]>([]);
  const [skipped, setSkipped] = useState(0);
  const [title, setTitle] = useState("");
  const [makePower, setMakePower] = useState(true);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ created: number; reused: number } | null>(null);
  const nextKey = useRef(0);
  // El archivo elegido, para guardarlo junto al power, y el power ya creado si falló ese guardado.
  const [file, setFile] = useState<File | null>(null);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const createdId = useRef<string | null>(null);
  const [powerId, setPowerId] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setDone(null);
    if (!/\.pptx$/i.test(file.name)) {
      setError("Tiene que ser un archivo .pptx (PowerPoint). Si es un .ppt viejo, abrilo y guardalo como .pptx.");
      return;
    }
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      setError(`El archivo pesa más de ${MAX_FILE_MB} MB.`);
      return;
    }
    setReading(true);
    try {
      const draft = await readPower(file);
      if (draft.songs.length === 0) {
        setError("No encontramos canciones en ese PowerPoint (¿las hojas son imágenes?).");
        return;
      }
      // Canciones que ya están cargadas: se reconocen por la letra, no por el título.
      let existing: (Existing & { body: string })[] = [];
      const res = await fetch("/api/songs/lyrics", { cache: "no-store" });
      if (res.status === 401) {
        setError("Se venció la sesión. Entrá de nuevo y volvé a subir el archivo.");
        return;
      }
      if (res.ok) existing = (await res.json()).songs ?? [];
      setRows(
        draft.songs.map((song) => {
          let best: (Existing & { score: number }) | undefined;
          for (const e of existing) {
            const score = Math.min(lyricsSimilarity(song.body, e.body), lyricsSimilarity(e.body, song.body));
            if (score >= SAME_SONG && (!best || score > best.score)) best = { id: e.id, title: e.title, artist: e.artist, score };
          }
          return { ...song, key: nextKey.current++, match: best, useExisting: !!best };
        })
      );
      setDividers(draft.dividers);
      setSkipped(draft.skipped);
      setTitle(file.name.replace(/\.pptx$/i, "").trim());
      setFile(file);
      setKeepOriginal(true);
      createdId.current = null;
      setPowerId(null);
    } catch {
      setError("No pudimos leer ese archivo. Fijate que sea un PowerPoint (.pptx) y que no esté dañado.");
    } finally {
      setReading(false);
    }
  }

  const patch = (key: number, changes: Partial<Row>) =>
    setRows((prev) => prev?.map((r) => (r.key === key ? { ...r, ...changes } : r)) ?? null);

  /** Aplica un cambio de estructura (unir, quitar) manteniendo lo que se editó en pantalla. */
  function restructure(change: (draft: PowerDraft) => PowerDraft) {
    if (!rows) return;
    const next = change({ songs: rows, dividers, skipped });
    setRows(next.songs as Row[]);
    setDividers(next.dividers);
  }

  /** Guarda el archivo elegido junto al power. Si falla avisa y devuelve false. */
  async function uploadOriginal(id: string): Promise<boolean> {
    if (!file) return true;
    setSaving("Guardando el PowerPoint original...");
    try {
      const res = await fetch(`/api/setlists/${id}/original?name=${encodeURIComponent(file.name)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      });
      if (res.ok) return true;
      const data = await res.json().catch(() => ({}));
      setError(`El power ya quedó armado, pero no se pudo guardar el PowerPoint original: ${data.error ?? "error desconocido"}`);
    } catch {
      setError("El power ya quedó armado, pero se cortó la conexión al guardar el PowerPoint original.");
    }
    return false;
  }

  async function handleSave() {
    if (!rows || saving) return;
    setError(null);
    const missing = rows.find((r) => !r.useExisting && (!r.title.trim() || !r.body.trim()));
    if (missing) {
      setError("Hay una canción sin título o sin letra. Completala o quitala de la lista.");
      return;
    }
    if (makePower && !title.trim()) {
      setError("Poné un nombre para el power.");
      return;
    }
    let created = 0;
    let reused = 0;
    const ids: string[] = [];
    try {
      for (const [i, row] of rows.entries()) {
        if (row.useExisting && row.match) {
          ids.push(row.match.id);
          reused++;
          continue;
        }
        if (row.savedId) {
          ids.push(row.savedId);
          created++;
          continue;
        }
        setSaving(`Guardando canción ${i + 1} de ${rows.length}...`);
        const res = await fetch("/api/songs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: row.title.trim(),
            artist: row.artist.trim() || "Desconocido",
            originalKey: row.originalKey.trim() || "C",
            tags: row.tags,
            body: row.body,
            force: true,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setError("Se venció la sesión. Entrá de nuevo en otra pestaña y tocá Guardar otra vez: lo ya guardado no se repite.");
          return;
        }
        if (!res.ok || !data.song?.id) {
          setError(`No se pudo guardar "${row.title}": ${data.error ?? "error desconocido"}. Lo anterior ya quedó guardado.`);
          return;
        }
        patch(row.key, { savedId: data.song.id });
        ids.push(data.song.id);
        created++;
      }

      if (!makePower) {
        setDone({ created, reused });
        setRows(null);
        return;
      }
      const canKeep = keepOriginal && !!file && file.size <= ORIGINAL_MAX_MB * 1024 * 1024;
      // El power ya se armó en un intento anterior y solo faltó guardar el archivo.
      if (createdId.current) {
        if (canKeep && !(await uploadOriginal(createdId.current))) return;
        router.push(`/admin/powers/${createdId.current}/editar`);
        return;
      }
      setSaving("Armando el power...");
      // Una canción repetida en el power cuenta una sola vez: los divisores se corren con ella.
      const seen = new Set<string>();
      const songIds: string[] = [];
      let fixed = dividers;
      ids.forEach((id) => {
        if (seen.has(id)) {
          const at = songIds.length;
          fixed = fixed.map((d) => (d.position > at ? { ...d, position: d.position - 1 } : d));
          return;
        }
        seen.add(id);
        songIds.push(id);
      });
      const res = await fetch("/api/setlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), songIds, dividers: fixed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.setlist?.id) {
        setError(`Las canciones se guardaron, pero no se pudo armar el power: ${data.error ?? "error desconocido"}. Tocá Guardar otra vez.`);
        return;
      }
      createdId.current = data.setlist.id;
      setPowerId(data.setlist.id);
      if (canKeep && !(await uploadOriginal(data.setlist.id))) return;
      router.push(`/admin/powers/${data.setlist.id}/editar`);
    } catch {
      setError("Se cortó la conexión. Tocá Guardar otra vez: lo ya guardado no se repite.");
    } finally {
      setSaving(null);
    }
  }

  if (done) {
    return (
      <div className="px-5">
        <p className="rounded-2xl border border-plum/60 bg-night/40 p-4 text-sm text-mist">
          Listo: {done.created} {done.created === 1 ? "canción nueva cargada" : "canciones nuevas cargadas"}
          {done.reused > 0 ? ` y ${done.reused} que ya estaban` : ""}.
        </p>
        <Link href="/canciones" className="mt-4 inline-block text-sm text-chord-gold underline">
          Ver las canciones
        </Link>
      </div>
    );
  }

  if (!rows) {
    return (
      <div className="flex flex-col gap-4 px-5">
        <p className="text-sm text-lilac-light">
          Elegí un PowerPoint ya armado (.pptx). La app lee las canciones con sus acordes y las secciones, te las muestra
          para revisar y después las guarda y arma el power.
        </p>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-plum bg-night/40 px-4 py-10 text-center">
          <span className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-night">
            {reading ? "Leyendo..." : "Elegir archivo"}
          </span>
          <span className="text-xs text-lilac-light">El archivo no se sube a ningún lado: se lee en este dispositivo.</span>
          <input
            type="file"
            accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
            className="hidden"
            disabled={reading}
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-300">
            {error}
          </p>
        )}
      </div>
    );
  }

  const newCount = rows.filter((r) => !r.useExisting).length;
  const doubts = rows.reduce((n, r) => n + (r.useExisting ? 0 : r.doubts), 0);

  return (
    <div className="flex flex-col gap-4 px-5 pb-40">
      <p className="text-sm text-lilac-light">
        Encontramos {rows.length} {rows.length === 1 ? "canción" : "canciones"}: {newCount} para cargar y{" "}
        {rows.length - newCount} que ya están en la app.
        {skipped > 0 ? ` ${skipped} ${skipped === 1 ? "hoja no tenía" : "hojas no tenían"} texto y se saltearon.` : ""}
        {doubts > 0 ? ` En ${doubts} ${doubts === 1 ? "renglón" : "renglones"} no quedó claro si era un acorde: revisalos.` : ""}
      </p>
      <p className="text-xs text-lilac-light">
        Revisá los títulos (salen del primer verso), y si una canción quedó partida en dos hojas tocá «Unir con la
        anterior».
      </p>

      <label className="flex items-center gap-2 text-sm text-mist">
        <input type="checkbox" checked={makePower} onChange={(e) => setMakePower(e.target.checked)} className="h-4 w-4" />
        Armar también el power con este orden
      </label>
      {makePower && (
        <input
          aria-label="Nombre del power"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Nombre del power"
          maxLength={200}
          className={inputClass}
        />
      )}
      {makePower &&
        file &&
        (file.size <= ORIGINAL_MAX_MB * 1024 * 1024 ? (
          <label className="flex items-center gap-2 text-sm text-mist">
            <input type="checkbox" checked={keepOriginal} onChange={(e) => setKeepOriginal(e.target.checked)} className="h-4 w-4" />
            Guardar también el PowerPoint original para descargarlo
          </label>
        ) : (
          <p className="text-xs text-lilac-light">
            El archivo pesa más de {ORIGINAL_MAX_MB} MB: las canciones se cargan igual, pero el PowerPoint original no se
            puede guardar.
          </p>
        ))}

      <ol className="flex flex-col gap-3">
        {rows.map((row, i) => (
          <li key={row.key} className="flex flex-col gap-3">
            {dividers
              .filter((d) => d.position === i)
              .map((d, di) => (
                <span key={di} className="self-start rounded-full border border-accent/60 bg-night/50 px-3 py-1 text-xs font-medium tracking-wide text-accent">
                  {d.name}
                </span>
              ))}
            <div className="rounded-2xl border border-plum/60 bg-night/40 p-3">
              <div className="mb-2 flex items-center justify-between gap-2 text-xs text-lilac-light">
                <span>
                  {i + 1}. {row.slides.length === 1 ? "Hoja" : "Hojas"} {row.slides.join(" + ")}
                </span>
                <span className="flex gap-3">
                  {i > 0 && (
                    <button type="button" className="underline" onClick={() => restructure((d) => mergeWithPrevious(d, i))}>
                      Unir con la anterior
                    </button>
                  )}
                  <button type="button" className="underline" onClick={() => restructure((d) => removeSong(d, i))}>
                    Quitar
                  </button>
                </span>
              </div>

              {row.match && (
                <label className="mb-2 flex items-start gap-2 text-sm text-mist">
                  <input
                    type="checkbox"
                    checked={row.useExisting}
                    onChange={(e) => patch(row.key, { useExisting: e.target.checked })}
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>
                    Ya está cargada como <strong>{row.match.title}</strong>
                    {row.match.artist ? ` (${row.match.artist})` : ""}: usar esa
                  </span>
                </label>
              )}

              {!row.useExisting && (
                <div className="flex flex-col gap-2">
                  <input
                    aria-label={`Título de la canción ${i + 1}`}
                    value={row.title}
                    onChange={(e) => patch(row.key, { title: e.target.value })}
                    placeholder="Título"
                    maxLength={200}
                    className={inputClass}
                  />
                  <div className="flex gap-2">
                    <input
                      aria-label={`Artista de la canción ${i + 1}`}
                      value={row.artist}
                      onChange={(e) => patch(row.key, { artist: e.target.value })}
                      placeholder="Artista"
                      maxLength={200}
                      className={inputClass}
                    />
                    <input
                      aria-label={`Tono de la canción ${i + 1}`}
                      value={row.originalKey}
                      onChange={(e) => patch(row.key, { originalKey: e.target.value })}
                      placeholder="Tono"
                      maxLength={12}
                      className={`${inputClass} max-w-24`}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {SONG_TAGS.map((tag: SongTag) => {
                      const on = row.tags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={on}
                          onClick={() => patch(row.key, { tags: on ? row.tags.filter((t) => t !== tag) : [...row.tags, tag] })}
                          className={`rounded-full border px-3 py-1 text-xs ${
                            on ? "border-accent bg-accent text-night" : "border-plum text-lilac-light"
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                  {row.doubts > 0 && (
                    <p className="text-xs text-chord-gold">
                      {row.doubts === 1 ? "Hay un renglón" : `Hay ${row.doubts} renglones`} donde no quedó claro si era un acorde.
                    </p>
                  )}
                  <details>
                    <summary className="cursor-pointer select-none text-xs text-lilac-light">
                      Ver y corregir letra y acordes ({row.body.split("\n").length} renglones)
                    </summary>
                    <textarea
                      aria-label={`Letra de la canción ${i + 1}`}
                      value={row.body}
                      onChange={(e) => patch(row.key, { body: e.target.value })}
                      rows={Math.min(24, row.body.split("\n").length + 1)}
                      spellCheck={false}
                      className={`${inputClass} mt-2 resize-y whitespace-pre font-mono text-xs`}
                    />
                  </details>
                </div>
              )}
            </div>
          </li>
        ))}
        {dividers
          .filter((d) => d.position >= rows.length)
          .map((d, di) => (
            <li key={`end-${di}`}>
              <span className="rounded-full border border-accent/60 bg-night/50 px-3 py-1 text-xs font-medium tracking-wide text-accent">
                {d.name}
              </span>
            </li>
          ))}
      </ol>

      <div className="sticky bottom-[5.5rem] z-30 flex flex-col gap-2 rounded-2xl border border-plum bg-night/95 p-3 shadow-lg">
        {error && (
          <p role="alert" className="text-sm text-red-300">
            {error}
          </p>
        )}
        {powerId && !saving && (
          <p className="text-xs text-lilac-light">
            Tocá Guardar para intentar de nuevo, o{" "}
            <Link href={`/admin/powers/${powerId}/editar`} className="text-chord-gold underline">
              seguí al power sin el archivo
            </Link>
            .
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-lilac-light">
            {saving ?? `${newCount} ${newCount === 1 ? "canción nueva" : "canciones nuevas"}${makePower ? " · arma el power" : ""}`}
          </span>
          <span className="flex items-center gap-3">
            <button type="button" className="text-sm text-lilac-light" disabled={!!saving} onClick={() => setRows(null)}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={!!saving}
              className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-night disabled:opacity-60"
            >
              {makePower ? "Guardar power" : "Guardar canciones"}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
