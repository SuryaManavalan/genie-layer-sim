import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../../../../packages/shared/errors.ts";
import type { Logger } from "../../../../packages/shared/logger.ts";
import { assertCanSeeLocation, assertHost, assertVisible, loadEvent, requireScope } from "../authz/policy.ts";
import { resolveLocation } from "../clients/geo.ts";
import type { Db } from "../db/queries.ts";

const idOf = (req: FastifyRequest) => (req.params as { id: string }).id;

export function eventRoutes(app: FastifyInstance, db: Db, log: Logger) {
  app.get("/events", async (req) => {
    requireScope(req.principal!, "events:read");
    const rows = await db.openEvents();
    return rows.map((r) => ({ id: r.id, title: r.title, startsAt: r.starts_at, hostName: r.host_name }));
  });

  app.get("/events/:id", async (req) => {
    const p = req.principal!;
    requireScope(p, "events:read");
    const event = await loadEvent(db, idOf(req));
    await assertVisible(db, p, event);
    return {
      id: event.id,
      title: event.title,
      startsAt: event.starts_at,
      visibility: event.visibility,
      status: event.status,
      hostName: await db.hostName(event.host_id),
      capacity: event.capacity,
      confirmedCount: await db.confirmedCount(event.id),
    };
  });

  app.get("/events/:id/location", async (req) => {
    const p = req.principal!;
    requireScope(p, "events:location");
    const event = await loadEvent(db, idOf(req));
    await assertVisible(db, p, event);
    await assertCanSeeLocation(db, p, event);
    if (event.status === "cancelled") throw new HttpError(410, "event_cancelled", { eventId: event.id });
    const venue = await db.venue(event.venue_id);
    const geo = await resolveLocation(venue, log);
    return {
      eventId: event.id,
      venueName: venue.name,
      address: venue.address,
      city: venue.city,
      timezone: venue.timezone,
      startsAt: event.starts_at,
      formatted: geo.formatted,
      lat: geo.lat,
      lng: geo.lng,
    };
  });

  app.get("/events/:id/attendees", async (req) => {
    const p = req.principal!;
    requireScope(p, "events:manage");
    const event = await loadEvent(db, idOf(req));
    await assertVisible(db, p, event);
    assertHost(p, event);
    const rows = await db.attendees(event.id);
    return rows.map((r) => ({ userId: r.user_id, name: r.name, email: r.email, status: r.status }));
  });
}
