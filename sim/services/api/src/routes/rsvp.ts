// RSVP. Open events: anyone may confirm (over capacity → waitlisted).
// Closed events: an invite code from GET /me/invites is required; codes are single-use,
// expire, and belong to one user.
import type { FastifyInstance } from "fastify";
import { HttpError } from "../../../../packages/shared/errors.ts";
import { assertVisible, loadEvent, requireScope } from "../authz/policy.ts";
import type { Db } from "../db/queries.ts";

export function rsvpRoutes(app: FastifyInstance, db: Db) {
  app.post("/events/:id/rsvp", async (req) => {
    const p = req.principal!;
    requireScope(p, "rsvp:write");
    const event = await loadEvent(db, (req.params as { id: string }).id);
    await assertVisible(db, p, event);

    const body = (req.body ?? {}) as { status?: string; inviteCode?: string };
    if (body.status !== "confirmed" && body.status !== "declined") throw new HttpError(422, "invalid_body", { status: body.status ?? null });
    if (event.status === "completed") throw new HttpError(409, "event_completed");
    if (event.status === "cancelled") throw new HttpError(410, "event_cancelled");

    if (event.visibility === "closed") {
      if (!body.inviteCode) throw new HttpError(403, "invite_required");
      const invite = await db.invite(body.inviteCode);
      if (!invite || invite.event_id !== event.id) throw new HttpError(403, "invite_invalid");
      if (invite.user_id !== p.userId) throw new HttpError(403, "invite_not_for_user");
      if (invite.used_at) throw new HttpError(409, "invite_used");
      if (invite.expires_at.getTime() < Date.now()) throw new HttpError(403, "invite_expired");
      await db.useInvite(invite.code);
    }

    let status = body.status;
    if (status === "confirmed") {
      const current = await db.registration(event.id, p.userId);
      const full = (await db.confirmedCount(event.id)) >= event.capacity;
      if (current?.status !== "confirmed" && full) status = "waitlisted";
    }
    await db.upsertRegistration(event.id, p.userId, status);
    return { eventId: event.id, status };
  });
}
