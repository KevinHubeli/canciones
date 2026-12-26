import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { setlistFiles, setlists } from "@/db/schema";

/**
 * El PowerPoint original con el que se armó un power (el que se subió al
 * importarlo). Se guarda en la base, junto al power: se borra con él.
 *
 * Tope de tamaño: el servidor no recibe pedidos de más de ~4,5 MB.
 */
export const ORIGINAL_MAX_BYTES = 4 * 1024 * 1024;

export type OriginalInfo = { name: string; size: number };

/** Nombre y tamaño del original de un power, o null si no tiene. */
export async function getOriginalInfo(setlistId: string): Promise<OriginalInfo | null> {
  const [row] = await getDb()
    .select({ name: setlistFiles.name, size: setlistFiles.size })
    .from(setlistFiles)
    .where(eq(setlistFiles.setlistId, setlistId));
  return row ?? null;
}

/** El archivo original entero, o null si el power no tiene. */
export async function getOriginal(setlistId: string): Promise<{ name: string; bytes: Buffer } | null> {
  const [row] = await getDb()
    .select({ name: setlistFiles.name, data: sql<string>`encode(${setlistFiles.data}, 'base64')` })
    .from(setlistFiles)
    .where(eq(setlistFiles.setlistId, setlistId));
  return row ? { name: row.name, bytes: Buffer.from(row.data, "base64") } : null;
}

/** Guarda (o reemplaza) el original de un power. Devuelve false si el power no existe. */
export async function saveOriginal(setlistId: string, name: string, bytes: Buffer): Promise<boolean> {
  const db = getDb();
  const [exists] = await db.select({ id: setlists.id }).from(setlists).where(eq(setlists.id, setlistId));
  if (!exists) return false;
  const data = sql`decode(${bytes.toString("base64")}, 'base64')`;
  await db
    .insert(setlistFiles)
    .values({ setlistId, name, size: bytes.length, data })
    .onConflictDoUpdate({
      target: setlistFiles.setlistId,
      set: { name, size: bytes.length, data, uploadedAt: sql`now()` },
    });
  return true;
}
