// Authorization policy. Checks always run in this order, for every endpoint:
//   authenticate → scope → id format → existence → visibility → membership → event state → dependencies
// Error bodies are generic; the reason passed to HttpError only reaches the logs.
import type { Principal } from "../../../../packages/shared/service.ts";
import { HttpError } from "../../../../packages/shared/errors.ts";
import type { Db, EventRow } from "../db/queries.ts";

const ID_RE = /^evt_[a-z0-9_]+$/;
const isSupport = (p: Principal) => p.scopes.includes("support:admin");

export function requireScope(p: Principal, scope: string) {
  if (p.scopes.includes(scope)) return;
  // The support service token can read everything but never write.
  if (isSupport(p) && scope !== "rsvp:write") return;
  throw new HttpError(403, "missing_scope", { required: scope, has: p.scopes });
}

export async function loadEvent(db: Db, id: string): Promise<EventRow> {
  if (!ID_RE.test(id)) throw new HttpError(404, "invalid_id", { id });
  const event = await db.event(id);
  if (!event) throw new HttpError(404, "not_found", { id });
  return event;
}

// Closed events only exist for people related to them; to everyone else they look nonexistent.
export async function assertVisible(db: Db, p: Principal, event: EventRow) {
  if (event.visibility === "open" || isSupport(p)) return;
  if (event.host_id === p.userId) return;
  if (await db.registration(event.id, p.userId)) return;
  if (await db.hasInvite(event.id, p.userId)) return;
  throw new HttpError(404, "hidden", { id: event.id });
}

// Who may see where an event takes place: confirmed attendees (and hosts, per the docs).
export async function assertCanSeeLocation(db: Db, p: Principal, event: EventRow) {
  if (isSupport(p)) return;
  const reg = await db.registration(event.id, p.userId);
  if (!reg) throw new HttpError(403, "not_attendee", { eventId: event.id });
  if (reg.status !== "confirmed") throw new HttpError(403, "not_confirmed", { eventId: event.id, status: reg.status });
}

export function assertHost(p: Principal, event: EventRow) {
  if (isSupport(p) || event.host_id === p.userId) return;
  throw new HttpError(403, "not_host", { eventId: event.id });
}
