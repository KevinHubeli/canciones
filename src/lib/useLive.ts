"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  isStaleLive,
  liveRole,
  nextPollDelay,
  parseLive,
  type LiveRole,
  type LiveState,
} from "@/lib/liveSync";
import { readStored, useStoredString, writeStored } from "@/lib/useStoredString";

const DEVICE_KEY = "cancionero:device";
const LEADING_KEY = "cancionero:liveLeading"; // id del power que dirige este dispositivo
const PAUSED_KEY = "cancionero:livePaused"; // id del power que se dejó de seguir
const REQUEST_TIMEOUT_MS = 6000;

// Sobreviven al pasar de una canción a otra (el visor se vuelve a montar).
const lastKnown = new Map<string, LiveState | null>();
const lastSeen = new Map<string, number>();

function deviceId(): string {
  let id = readStored(DEVICE_KEY);
  if (!id) {
    // randomUUID solo existe en https o localhost; por IP de la red local hay que armarlo.
    id =
      crypto.randomUUID?.() ??
      "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16)
      );
    writeStored(DEVICE_KEY, id);
  }
  return id;
}

export type Live = {
  live: LiveState | null;
  role: LiveRole;
  /** Aviso para mostrar ("needs-login" o un texto de error). */
  problem: string | null;
  /** Empieza a dirigir desde esta canción. Devuelve si se pudo. */
  lead: (songId: string) => Promise<boolean>;
  stop: () => void;
  pause: () => void;
  resume: () => void;
};

/**
 * Estado en vivo de un power. `currentSongId` es la canción abierta en el visor:
 * si este dispositivo dirige, cada vez que cambia se le avisa al equipo.
 */
export function useLive(powerId: string | undefined, currentSongId?: string): Live {
  const [live, setLiveState] = useState<LiveState | null>(() =>
    powerId ? (lastKnown.get(powerId) ?? null) : null
  );
  const [problem, setProblem] = useState<string | null>(null);
  const device = useStoredString(DEVICE_KEY);
  const leading = useStoredString(LEADING_KEY) === powerId && powerId !== undefined;
  const paused = useStoredString(PAUSED_KEY) === powerId;
  const wake = useRef<() => void>(() => {});

  const accept = useCallback(
    (next: LiveState | null) => {
      if (!powerId || isStaleLive(next, lastSeen.get(powerId) ?? 0)) return;
      if (next) lastSeen.set(powerId, next.updatedAt);
      lastKnown.set(powerId, next);
      setLiveState(next);
      // Otra persona tomó la dirección: este dispositivo pasa a seguirla.
      if (next && readStored(LEADING_KEY) === powerId && next.leaderId !== deviceId()) {
        writeStored(LEADING_KEY, "");
      }
    },
    [powerId]
  );

  const send = useCallback(
    async (songId: string, take: boolean): Promise<"ok" | "lost" | "login" | "error"> => {
      const res = await fetch(`/api/setlists/${powerId}/live`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ songId, deviceId: deviceId(), seq: Date.now(), take }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).catch(() => null);
      if (!res) return "error";
      if (res.status === 401) return "login";
      const data = await res.json().catch(() => null);
      if (res.ok) accept(parseLive(data));
      return res.ok ? "ok" : res.status === 409 ? "lost" : "error";
    },
    [powerId, accept]
  );

  // Preguntar qué se está tocando. Con la pantalla apagada o la app atrás, no se pregunta nada.
  useEffect(() => {
    if (!powerId) return;
    let cancelled = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      clearTimeout(timer);
      if (cancelled || busy || document.visibilityState === "hidden") return;
      busy = true;
      let result: "live" | "idle" | "error" = "error";
      try {
        const res = await fetch(`/api/setlists/${powerId}/live`, {
          cache: "no-store",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (res.ok) {
          const next = parseLive(await res.json());
          if (!cancelled) accept(next);
          result = next ? "live" : "idle";
        }
      } catch {
        // sin señal: se vuelve a probar; mientras tanto queda la última canción conocida
      }
      busy = false;
      if (!cancelled) timer = setTimeout(poll, nextPollDelay(result));
    }

    wake.current = () => void poll();
    const onWake = () => void poll();
    void poll();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("online", onWake);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("online", onWake);
    };
  }, [powerId, accept]);

  // Quien dirige avisa en qué canción está, e insiste si en ese momento no había señal.
  useEffect(() => {
    if (!leading || !currentSongId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function announce() {
      if (powerId && lastKnown.get(powerId)?.songId === currentSongId) return;
      const result = await send(currentSongId!, false);
      if (cancelled) return;
      if (result === "error") {
        setProblem("Sin conexión: el equipo todavía no ve este cambio.");
        timer = setTimeout(announce, 2000);
        return;
      }
      setProblem(result === "login" ? "needs-login" : null);
      if (result !== "ok") writeStored(LEADING_KEY, "");
    }
    void announce();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [leading, currentSongId, powerId, send]);

  const lead = useCallback(
    async (songId: string) => {
      setProblem(null);
      const result = await send(songId, true);
      if (result !== "ok") {
        setProblem(result === "login" ? "needs-login" : "No pudimos empezar. Probá de nuevo.");
        return false;
      }
      writeStored(LEADING_KEY, powerId ?? "");
      writeStored(PAUSED_KEY, "");
      return true;
    },
    [send, powerId]
  );

  const stop = useCallback(() => {
    writeStored(LEADING_KEY, "");
    setProblem(null);
    // Una respuesta que ya venía en camino no tiene que revivir el vivo que se termina.
    if (powerId) lastSeen.set(powerId, (lastSeen.get(powerId) ?? 0) + 1);
    accept(null);
    fetch(`/api/setlists/${powerId}/live?device=${deviceId()}`, { method: "DELETE", keepalive: true })
      .catch(() => {})
      .finally(() => wake.current());
  }, [powerId, accept]);

  const pause = useCallback(() => writeStored(PAUSED_KEY, powerId ?? ""), [powerId]);
  const resume = useCallback(() => {
    writeStored(PAUSED_KEY, "");
    wake.current();
  }, []);

  return { live, role: liveRole({ live, deviceId: device, leading, paused }), problem, lead, stop, pause, resume };
}
