// Lógica pura del modo en vivo del lado del celular (sin React ni red), para poder probarla.

export type LiveState = {
  songId: string;
  title: string;
  /** Nombre de quien dirige. */
  leader: string;
  /** Dispositivo que dirige: la misma persona puede tener la app abierta en dos. */
  leaderId: string;
  updatedAt: number;
};

/** Cada cuánto se pregunta: seguido mientras hay alguien dirigiendo, tranquilo si no. */
export const POLL_LIVE_MS = 1500;
export const POLL_IDLE_MS = 8000;
export const POLL_ERROR_MS = 5000;

export function nextPollDelay(result: "live" | "idle" | "error"): number {
  return result === "live" ? POLL_LIVE_MS : result === "idle" ? POLL_IDLE_MS : POLL_ERROR_MS;
}

/**
 * ¿Esta respuesta es más vieja que lo último que se supo? Pasa si llega tarde
 * o de una copia intermedia: hacerle caso devolvería a todos a la canción anterior.
 */
export function isStaleLive(live: LiveState | null, lastSeen: number): boolean {
  return live !== null && live.updatedAt < lastSeen;
}

export type LiveRole = "leading" | "following" | "paused" | "none";

export function liveRole(opts: {
  live: LiveState | null;
  deviceId: string | null;
  leading: boolean;
  paused: boolean;
}): LiveRole {
  if (opts.leading && (!opts.live || opts.live.leaderId === opts.deviceId)) return "leading";
  if (!opts.live) return "none";
  return opts.paused ? "paused" : "following";
}

export function parseLive(data: unknown): LiveState | null {
  const live = (data as { live?: unknown } | null)?.live as Partial<LiveState> | null | undefined;
  if (!live || typeof live.songId !== "string" || typeof live.updatedAt !== "number") return null;
  return {
    songId: live.songId,
    title: String(live.title ?? ""),
    leader: String(live.leader ?? ""),
    leaderId: String(live.leaderId ?? ""),
    updatedAt: live.updatedAt,
  };
}
