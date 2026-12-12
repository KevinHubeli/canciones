import type { NextRequest } from "next/server";

/**
 * Lee el cuerpo JSON de un pedido y devuelve el objeto, o null si el cuerpo no
 * es JSON válido o no es un objeto (null, un array, un número, un texto...).
 * Así las rutas pueden desestructurar sin miedo a un TypeError (que sería un 500).
 */
export async function readJsonObject(
  request: Pick<NextRequest, "json">
): Promise<Record<string, unknown> | null> {
  try {
    return asPlainObject(await request.json());
  } catch {
    return null;
  }
}

/** Igual que readJsonObject, pero un cuerpo vacío es válido y da {} (para pedidos con cuerpo opcional). */
export async function readOptionalJsonObject(
  request: Pick<NextRequest, "text">
): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.text();
    if (!raw.trim()) return {};
    return asPlainObject(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** El valor si es un objeto común (no null ni array), si no null. */
export function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export const INVALID_REQUEST = "Solicitud inválida.";

/**
 * `expectedUpdatedAt` de un cuerpo (el `updatedAt` que el cliente cargó), en
 * milisegundos. undefined si no vino; null si vino pero no es una fecha ISO válida.
 */
export function parseExpectedUpdatedAt(input: unknown): number | undefined | null {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(input)) return null;
  const ms = new Date(input).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** ¿Hay que frenar el guardado porque la fila cambió desde que el cliente la cargó? */
export function isStale(expectedMs: number | undefined, current: Date, force: boolean): boolean {
  return expectedMs !== undefined && !force && current.getTime() !== expectedMs;
}
