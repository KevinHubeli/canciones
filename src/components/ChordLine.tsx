import {
  displayChord,
  layoutChordColumns,
  parseSongLine,
  prefersFlats,
  toEnglishNotation,
  transposeChord,
  wrapLine,
  type ChordNotation,
} from "@/lib/chords";

type ResolvedChord = { index: number; label: string; lookup: string };

export default function ChordLine({
  raw,
  semitones,
  notation,
  textSizeClass = "",
  interactive,
  maxCharsPerRow,
  originalKey,
  dense = false,
}: {
  raw: string;
  semitones: number;
  notation: ChordNotation;
  textSizeClass?: string;
  interactive: boolean;
  maxCharsPerRow?: number | null;
  /** Tono original de la canción: con él, los tonos bemol se escriben con bemoles (Bb, Eb, Ab). */
  originalKey?: string;
  /** Renglones apretados, para que la canción entera entre en pantalla (ver viewerFit). */
  dense?: boolean;
}) {
  const leading = dense ? "leading-[1.2]" : "leading-relaxed";
  const { lyrics, chords } = parseSongLine(raw);

  if (chords.length === 0) {
    const plainRows = maxCharsPerRow
      ? wrapLine<ResolvedChord>(lyrics, [], maxCharsPerRow)
      : [{ lyrics, chords: [] as ResolvedChord[] }];
    return (
      <>
        {plainRows.map((row, ri) => (
          <div
            key={ri}
            className={`whitespace-pre font-mono ${textSizeClass} ${leading} text-mist/90 [break-inside:avoid] ${
              dense && row.lyrics.trim() === "" ? "h-[0.6em] overflow-hidden" : ""
            }`}
          >
            {row.lyrics || " "}
          </div>
        ))}
      </>
    );
  }

  const flats = originalKey ? prefersFlats(originalKey, semitones) : undefined;
  const resolved: ResolvedChord[] = chords.map((c) => ({
    index: c.index,
    label: displayChord(c.chord, semitones, notation, originalKey),
    // El diagrama se busca siempre en notación inglesa (así lo esperan las
    // formas de guitarra/bajo); lo que se muestra respeta la preferencia del usuario.
    lookup: transposeChord(toEnglishNotation(c.chord), semitones, flats),
  }));

  // Sin ancho máximo no corta, pero igual arrima los acordes sueltos del final.
  const rows = wrapLine(lyrics, resolved, maxCharsPerRow ?? 0);

  return (
    <>
      {rows.map((row, ri) =>
        // Apretado: la parte de un verso cortado que no lleva acordes no reserva su fila.
        dense && row.chords.length === 0 ? (
          <div key={ri} className={`whitespace-pre font-mono ${textSizeClass} ${leading} text-mist/90 [break-inside:avoid]`}>
            {row.lyrics}
          </div>
        ) : (
        <div
          key={ri}
          className={`relative whitespace-pre font-mono ${textSizeClass} ${leading} ${
            dense ? "pt-[1.05em]" : "pt-[1.3em]"
          } [break-inside:avoid]`}
        >
          <div className={`absolute inset-x-0 top-0 ${dense ? "h-[1.05em]" : "h-[1.3em]"}`}>
            {/* Si dos acordes quedan pegados, el segundo se corre para no pisar al primero. */}
            {layoutChordColumns(row.chords).map((c, i) => (
              <span
                key={i}
                data-chord={interactive ? c.lookup : undefined}
                className={`absolute top-0 font-semibold text-chord-gold ${
                  interactive ? "cursor-pointer underline decoration-dotted underline-offset-4" : ""
                }`}
                style={{ left: `${c.col}ch` }}
              >
                {c.label}
              </span>
            ))}
          </div>
          {/* Renglón solo de acordes (intro, o los que sobraron del final): sin letra vacía abajo. */}
          {row.lyrics.trim() !== "" && <div className="text-mist/90">{row.lyrics}</div>}
        </div>
        )
      )}
    </>
  );
}
