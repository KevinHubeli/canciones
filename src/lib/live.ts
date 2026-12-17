import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import type { LiveState } from "@/lib/liveSync";

// "En vivo": quien dirige marca qué canción del power se está tocando y los
// celulares del equipo la siguen. Hay a lo sumo una fila por power.

/** Si nadie cambió de canción en este tiempo, quien dirigía se olvidó de terminar. */
const EXPIRES = sql`interval '4 hours'`;

type LiveRow = { song_id: string; title: string; leader: string; leader_id: string; updated_ms: number | string };

function toState(row: LiveRow): LiveState {
  return {
    songId: row.song_id,
    title: row.title,
    leader: row.leader,
    leaderId: row.leader_id,
    updatedAt: Number(row.updated_ms),
  };
}

export async function getLive(setlistId: string): Promise<LiveState | null> {
  const { rows } = await getDb().execute<LiveRow>(sql`
    SELECT l.song_id, s.title, l.leader, l.leader_id,
           floor(extract(epoch FROM l.updated_at) * 1000)::float8 AS updated_ms
    FROM live_sessions l
    JOIN songs s ON s.id = l.song_id AND s.deleted_at IS NULL
    WHERE l.setlist_id = ${setlistId} AND l.updated_at > now() - ${EXPIRES}
  `);
  return rows[0] ? toState(rows[0]) : null;
}

/**
 * Marca la canción que se está tocando. Con `take` empieza a dirigir (aunque
 * haya otra persona dirigiendo); sin `take` solo vale si este dispositivo sigue
 * siendo el que dirige. `seq` crece con cada cambio: un pedido viejo que llega
 * tarde no pisa a uno más nuevo. Devuelve false si no se aplicó.
 */
export async function setLive(input: {
  setlistId: string;
  songId: string;
  leader: string;
  leaderId: string;
  seq: number;
  take: boolean;
}): Promise<boolean> {
  const { setlistId, songId, leader, leaderId, seq, take } = input;
  const { rows } = await getDb().execute(sql`
    INSERT INTO live_sessions (setlist_id, song_id, leader, leader_id, seq, updated_at)
    SELECT p.id, ${songId}::uuid, ${leader}, ${leaderId}::uuid, ${seq}::bigint, now()
    FROM setlists p
    WHERE p.id = ${setlistId}
      AND ${songId}::uuid = ANY(p.song_ids)
      AND (${take}::boolean OR EXISTS (SELECT 1 FROM live_sessions WHERE setlist_id = p.id))
    ON CONFLICT (setlist_id) DO UPDATE
      SET song_id = EXCLUDED.song_id, leader = EXCLUDED.leader, leader_id = EXCLUDED.leader_id,
          seq = EXCLUDED.seq, updated_at = EXCLUDED.updated_at
      WHERE ${take}::boolean
         OR (live_sessions.leader_id = EXCLUDED.leader_id AND live_sessions.seq < EXCLUDED.seq)
    RETURNING setlist_id
  `);
  return rows.length > 0;
}

/** Termina el vivo, solo si lo sigue dirigiendo este dispositivo. */
export async function endLive(setlistId: string, leaderId: string): Promise<void> {
  await getDb().execute(
    sql`DELETE FROM live_sessions WHERE setlist_id = ${setlistId} AND leader_id = ${leaderId}::uuid`
  );
}
