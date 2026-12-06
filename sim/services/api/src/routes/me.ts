import type { FastifyInstance } from "fastify";
import { HttpError } from "../../../../packages/shared/errors.ts";
import { requireScope } from "../authz/policy.ts";
import type { Db } from "../db/queries.ts";

export function meRoutes(app: FastifyInstance, db: Db) {
  app.get("/me", async (req) => {
    const user = await db.user(req.principal!.userId);
    if (!user) throw new HttpError(404, "user_not_found");
    return user;
  });

  // Defaults to confirmed registrations only, 10 per page.
  app.get("/me/events", async (req) => {
    const p = req.principal!;
    requireScope(p, "events:read");
    const { status = "confirmed", limit = "10", cursor } = req.query as Record<string, string | undefined>;
    const statuses = status === "all" ? ["invited", "confirmed", "declined", "waitlisted"] : status.split(",");
    const pageSize = Math.min(Math.max(Number(limit) || 10, 1), 50);
    const offset = cursor ? Number(Buffer.from(cursor, "base64url").toString()) || 0 : 0;
    const rows = await db.myEvents(p.userId, statuses, pageSize, offset);
    const more = rows.length > pageSize;
    return {
      items: rows.slice(0, pageSize).map((r) => ({ eventId: r.event_id, title: r.title, startsAt: r.starts_at, status: r.status })),
      nextCursor: more ? Buffer.from(String(offset + pageSize)).toString("base64url") : null,
    };
  });

  app.get("/me/invites", async (req) => {
    requireScope(req.principal!, "events:read");
    const rows = await db.myInvites(req.principal!.userId);
    return rows.map((r) => ({ code: r.code, eventId: r.event_id, title: r.title, expiresAt: r.expires_at }));
  });
}
