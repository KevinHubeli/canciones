"use client";

import Link from "next/link";
import { Radio } from "lucide-react";
import type { Live } from "@/lib/useLive";

/** En el visor: quién dirige y si este celular lo está siguiendo. */
export default function LiveChip({ state, powerId }: { state: Live; powerId: string }) {
  const { live, role, problem, stop, pause, resume } = state;
  if (role === "none" && !problem) return null;

  const button = "-my-1 min-h-11 shrink-0 px-2 font-semibold text-accent";
  return (
    <div className="mt-2 flex items-center gap-2 rounded-full border border-accent/60 bg-night/60 pl-3 pr-2 text-xs text-mist">
      <Radio size={14} className={`shrink-0 ${role === "paused" ? "text-lilac-light" : "text-accent"}`} aria-hidden />
      <span className="min-w-0 flex-1 truncate" aria-live="polite">
        {problem === "needs-login"
          ? "Se cerró tu sesión: ya no estás dirigiendo"
          : (problem ??
            (role === "leading"
              ? "Dirigiendo: el equipo ve esta canción"
              : role === "following"
                ? `Siguiendo a ${live?.leader}`
                : `Se está tocando: ${live?.title}`))}
      </span>
      {problem === "needs-login" ? (
        <Link href={`/admin/login?next=/powers/${powerId}`} className={`${button} flex items-center`}>
          Entrar
        </Link>
      ) : role === "leading" ? (
        <button type="button" onClick={stop} className={button}>
          Terminar
        </button>
      ) : role === "following" ? (
        <button type="button" onClick={pause} className={button}>
          Pausar
        </button>
      ) : role === "paused" ? (
        <button type="button" onClick={resume} className={button}>
          Volver
        </button>
      ) : null}
    </div>
  );
}
