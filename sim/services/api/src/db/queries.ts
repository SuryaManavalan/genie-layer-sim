// Data access. Every query is logged at debug level with its parameters and a sample row,
// which is handy for debugging and also means the logs contain more than they should (I12).
import pg from "pg";
import type { Logger } from "../../../../packages/shared/logger.ts";

export type EventRow = {
  id: string; title: string; host_id: string; venue_id: string; starts_at: Date;
  visibility: "open" | "closed"; status: "scheduled" | "cancelled" | "completed"; capacity: number;
};
export type VenueRow = { id: string; name: string; address: string; city: string; timezone: string };
export type InviteRow = { code: string; event_id: string; user_id: string; expires_at: Date; used_at: Date | null };

export function createDb(url: string, log: Logger) {
  const pool = new pg.Pool({ connectionString: url, max: 5 });

  async function q<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const t0 = performance.now();
    const res = await pool.query(sql, params);
    log.debug({ msg: "sql", sql: sql.replace(/\s+/g, " ").trim(), params, rows: res.rowCount, sample: res.rows[0] ?? null, ms: Math.round(performance.now() - t0) });
    return res.rows as T[];
  }

  return {
    ping: () => q("SELECT 1"),
    user: async (id: string) => (await q<{ id: string; name: string; email: string }>("SELECT id, name, email FROM users WHERE id = $1", [id]))[0],
    event: async (id: string) => (await q<EventRow>("SELECT * FROM events WHERE id = $1", [id]))[0],
    venue: async (id: string) => (await q<VenueRow>("SELECT * FROM venues WHERE id = $1", [id]))[0],
    hostName: async (userId: string) => (await q<{ name: string }>("SELECT name FROM users WHERE id = $1", [userId]))[0]?.name,
    registration: async (eventId: string, userId: string) =>
      (await q<{ status: string }>("SELECT status FROM registrations WHERE event_id = $1 AND user_id = $2", [eventId, userId]))[0],
    hasInvite: async (eventId: string, userId: string) =>
      (await q("SELECT 1 FROM invites WHERE event_id = $1 AND user_id = $2", [eventId, userId])).length > 0,
    confirmedCount: async (eventId: string) =>
      Number((await q<{ n: string }>("SELECT count(*) AS n FROM registrations WHERE event_id = $1 AND status = 'confirmed'", [eventId]))[0].n),
    myEvents: (userId: string, statuses: string[], limit: number, offset: number) =>
      q<{ event_id: string; title: string; starts_at: Date; status: string }>(
        `SELECT r.event_id, e.title, e.starts_at, r.status FROM registrations r JOIN events e ON e.id = r.event_id
         WHERE r.user_id = $1 AND r.status = ANY($2) ORDER BY e.starts_at, e.id LIMIT $3 OFFSET $4`,
        [userId, statuses, limit + 1, offset]),
    myInvites: (userId: string) =>
      q<{ code: string; event_id: string; title: string; expires_at: Date }>(
        `SELECT i.code, i.event_id, e.title, i.expires_at FROM invites i JOIN events e ON e.id = i.event_id
         WHERE i.user_id = $1 AND i.used_at IS NULL AND i.expires_at > now() ORDER BY i.expires_at`, [userId]),
    openEvents: () =>
      q<{ id: string; title: string; starts_at: Date; host_name: string }>(
        `SELECT e.id, e.title, e.starts_at, u.name AS host_name FROM events e JOIN users u ON u.id = e.host_id
         WHERE e.visibility = 'open' AND e.status = 'scheduled' ORDER BY e.starts_at`),
    invite: async (code: string) => (await q<InviteRow>("SELECT * FROM invites WHERE code = $1", [code]))[0],
    useInvite: (code: string) => q("UPDATE invites SET used_at = now() WHERE code = $1", [code]),
    upsertRegistration: (eventId: string, userId: string, status: string) =>
      q(`INSERT INTO registrations (event_id, user_id, status, updated_at) VALUES ($1, $2, $3, now())
         ON CONFLICT (event_id, user_id) DO UPDATE SET status = EXCLUDED.status, updated_at = now()`, [eventId, userId, status]),
    attendees: (eventId: string) =>
      q<{ user_id: string; name: string; email: string; status: string }>(
        `SELECT r.user_id, u.name, u.email, r.status FROM registrations r JOIN users u ON u.id = r.user_id
         WHERE r.event_id = $1 ORDER BY r.status, u.name`, [eventId]),
  };
}
export type Db = ReturnType<typeof createDb>;
