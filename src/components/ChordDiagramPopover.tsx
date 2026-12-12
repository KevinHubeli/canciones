"use client";

import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  diagramBaseFret,
  diagramRows,
  getBassDiagram,
  getGuitarDiagram,
  getKeyboardDiagram,
  type FretDiagram as FretDiagramData,
  type KeyboardDiagram as KeyboardDiagramData,
} from "@/lib/chordDiagrams";

type Instrument = "guitar" | "bass" | "keyboard";

export default function ChordDiagramPopover({
  chord,
  onClose,
}: {
  chord: string;
  onClose: () => void;
}) {
  const [instrument, setInstrument] = useState<Instrument>("guitar");

  const guitar = getGuitarDiagram(chord);
  const bass = getBassDiagram(chord);
  const keyboard = getKeyboardDiagram(chord);
  const nothingAvailable = !guitar && !bass && !keyboard;
  const closeRef = useRef<HTMLButtonElement>(null);

  // Escape lo cierra (teclado externo / tablet) y el foco pasa al botón de cerrar.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseRef.current();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Va directo al <body>: si no, queda atrapado debajo de la barra de navegación.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Diagrama del acorde ${chord}`}
        className="max-h-[100dvh] w-full max-w-xs overflow-y-auto rounded-t-3xl bg-night p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="font-mono text-lg font-semibold text-chord-gold">{chord}</span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-plum text-mist"
          >
            <X size={16} />
          </button>
        </div>

        {nothingAvailable ? (
          <p className="py-6 text-center text-sm text-lilac-light">
            Diagrama no disponible para este acorde.
          </p>
        ) : (
          <>
            <div className="mb-4 flex justify-center gap-2">
              <Tab label="Guitarra" active={instrument === "guitar"} disabled={!guitar} onClick={() => setInstrument("guitar")} />
              <Tab label="Bajo" active={instrument === "bass"} disabled={!bass} onClick={() => setInstrument("bass")} />
              <Tab label="Teclado" active={instrument === "keyboard"} disabled={!keyboard} onClick={() => setInstrument("keyboard")} />
            </div>

            {instrument === "guitar" && guitar && <FretDiagram frets={guitar.frets} />}
            {instrument === "bass" && bass && <FretDiagram frets={bass.frets} />}
            {instrument === "keyboard" && keyboard && (
              <PianoDiagram activeKeys={keyboard.activeKeys} bassKey={keyboard.bassKey} />
            )}
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

function Tab({
  label,
  active,
  disabled,
  onClick,
}: {
  label: string;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`min-h-11 rounded-full px-4 text-xs font-medium ${
        active ? "bg-accent text-night" : "bg-plum text-lilac-light"
      } ${disabled ? "opacity-30" : ""}`}
    >
      {label}
    </button>
  );
}

function FretDiagram({ frets }: { frets: FretDiagramData["frets"] }) {
  const stringGap = 20;
  const width = stringGap * (frets.length - 1);
  const fretGap = 30;
  // Con cuerdas al aire (o si entra en los primeros trastes) se dibuja desde el
  // 1 con la cejuela gruesa; si no, desde el traste más bajo, con su número.
  const baseFret = diagramBaseFret(frets);
  const rows = diagramRows(frets);
  const height = fretGap * rows;

  return (
    <svg viewBox={`-10 -14 ${width + 24} ${height + 20}`} className="mx-auto h-44 w-full max-w-[180px]">
      {frets.map((_, s) => (
        <line
          key={`string-${s}`}
          x1={s * stringGap}
          y1={0}
          x2={s * stringGap}
          y2={height}
          stroke="#9a9a9d"
          strokeWidth={1}
        />
      ))}
      {Array.from({ length: rows + 1 }, (_, f) => f).map((f) => (
        <line
          key={`fret-${f}`}
          x1={0}
          y1={f * fretGap}
          x2={width}
          y2={f * fretGap}
          stroke="#9a9a9d"
          strokeWidth={f === 0 && baseFret === 1 ? 3 : 1}
        />
      ))}
      {baseFret > 1 && (
        <text x={width + 6} y={fretGap * 0.7} fontSize={10} fill="#9a9a9d">
          {baseFret}
        </text>
      )}
      {frets.map((f, i) => {
        const x = i * stringGap;
        if (f === -1) {
          return (
            <text key={`x-${i}`} x={x} y={-4} fontSize={10} textAnchor="middle" fill="#ff5a3c">
              ×
            </text>
          );
        }
        if (f === 0) {
          return <circle key={`o-${i}`} cx={x} cy={-6} r={3} fill="none" stroke="#9a9a9d" strokeWidth={1} />;
        }
        const rel = f - baseFret + 1;
        return <circle key={`d-${i}`} cx={x} cy={(rel - 0.5) * fretGap} r={5} fill="#ff5a3c" />;
      })}
    </svg>
  );
}

const WHITE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
// Semitono de la tecla negra que va justo después de cada tecla blanca (null = no hay negra ahí).
const BLACK_AFTER_WHITE: (number | null)[] = [1, 3, null, 6, 8, 10, null];

function PianoDiagram({
  activeKeys,
  bassKey,
}: {
  activeKeys: KeyboardDiagramData["activeKeys"];
  bassKey?: KeyboardDiagramData["bassKey"];
}) {
  const whiteWidth = 24;
  const whiteHeight = 90;
  const blackWidth = 14;
  const blackHeight = 55;
  const isActive = (semitone: number) => activeKeys.includes(semitone);
  // En un acorde con bajo ("D/F#") la nota del bajo se marca con otro color.
  const keyColor = (semitone: number, idle: string) =>
    semitone === bassKey ? "#e0a030" : isActive(semitone) ? "#ff5a3c" : idle;

  return (
    <svg
      viewBox={`0 0 ${whiteWidth * WHITE_SEMITONES.length} ${whiteHeight}`}
      className="mx-auto h-32 w-full max-w-[220px]"
    >
      {WHITE_SEMITONES.map((semitone, i) => (
        <rect
          key={`w-${i}`}
          x={i * whiteWidth}
          y={0}
          width={whiteWidth}
          height={whiteHeight}
          fill={keyColor(semitone, "#f2f2f0")}
          stroke="#2e2e31"
          strokeWidth={1}
        />
      ))}
      {BLACK_AFTER_WHITE.map((blackSemitone, i) => {
        if (blackSemitone === null) return null;
        const x = (i + 1) * whiteWidth - blackWidth / 2;
        return (
          <rect
            key={`b-${i}`}
            x={x}
            y={0}
            width={blackWidth}
            height={blackHeight}
            fill={keyColor(blackSemitone, "#0a0a0b")}
            stroke="#2e2e31"
            strokeWidth={1}
          />
        );
      })}
    </svg>
  );
}
