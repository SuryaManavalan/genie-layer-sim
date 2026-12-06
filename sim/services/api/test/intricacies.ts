// Reproduces every Event API intricacy (I1–I12) against the running stack and checks the
// HTTP status and the logged reason. Run: npm run test:intricacies (from sim/), after sim:reset.
const API = "http://localhost:4000";
const env = process.env;
let failures = 0;

async function call(token: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, trace: res.headers.get("x-trace-id")!, json };
}
async function reasonOf(trace: string) {
  await new Promise((r) => setTimeout(r, 150));
  const res = await fetch(`http://localhost:4002/traces/${trace}`, { headers: { authorization: `Bearer ${env.LOGS_API_TOKEN}` } });
  const lines = ((await res.json()) as { lines?: { service: string; method?: string; reason?: string }[] }).lines ?? [];
  return lines.find((l) => l.service === "api" && "method" in l)?.reason;
}
async function chaos(service: "geo" | "auth", mode: string) {
  const port = service === "geo" ? 4004 : 4001;
  await fetch(`http://localhost:${port}/__chaos`, { method: "POST", headers: { authorization: `Bearer ${env.CHAOS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ mode }) });
}
async function expect(id: string, what: string, r: { status: number; trace: string; json: unknown }, status: number, reason?: string) {
  const got = reason ? await reasonOf(r.trace) : undefined;
  const ok = r.status === status && (!reason || got === reason);
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${id.padEnd(4)} ${what.padEnd(58)} ${r.status}${reason ? ` ${got}` : ""}${ok ? "" : `   (expected ${status}${reason ? ` ${reason}` : ""})`}`);
}

const T = { priya: "tok_priya_read", marco: "tok_marco_full", dana: "tok_dana_old", sam: "tok_sam_host", jordan: "tok_jordan_qa", revoked: "tok_revoked_x", support: env.API_SUPPORT_TOKEN! };

await expect("I1", "priya location, confirmed but no events:location scope", await call(T.priya, "GET", "/events/evt_launch/location"), 403, "missing_scope");
await expect("I1", "priya location of a nonexistent event → still 403", await call(T.priya, "GET", "/events/evt_nope/location"), 403, "missing_scope");
const body = (await call(T.marco, "GET", "/events/evt_offsite/location")).json as { error?: unknown };
const generic = JSON.stringify(body).includes("forbidden") || JSON.stringify(body).includes("not_found") || !("reason" in ((body?.error ?? {}) as object));
console.log(`${generic ? "✓" : "✗"} I2   error bodies never include the reason`); if (!generic) failures++;
await expect("I3", "jordan views closed evt_boardroom → hidden as 404", await call(T.jordan, "GET", "/events/evt_boardroom"), 404, "hidden");
await expect("I3", "jordan views nonexistent event → same 404", await call(T.jordan, "GET", "/events/evt_nope"), 404, "not_found");
const p1 = await call(T.priya, "GET", "/me/events");
const offsiteMissing = !JSON.stringify(p1.json).includes("evt_offsite");
const pAll = await call(T.priya, "GET", "/me/events?status=all");
const ok4 = offsiteMissing && JSON.stringify(pAll.json).includes("evt_offsite");
console.log(`${ok4 ? "✓" : "✗"} I4   priya's invited evt_offsite only shows with ?status=all`); if (!ok4) failures++;
const m1 = (await call(T.marco, "GET", "/me/events")).json as { items: unknown[]; nextCursor: string | null };
const ok4b = m1.items.length === 10 && !!m1.nextCursor;
console.log(`${ok4b ? "✓" : "✗"} I4   marco's /me/events is paginated (10 + nextCursor)`); if (!ok4b) failures++;
const inv = (await call(T.marco, "GET", "/me/invites")).json as { code: string; eventId: string }[];
const gala = inv.find((i) => i.eventId === "evt_gala")!;
await expect("I5", "marco RSVP closed evt_gala without invite code", await call(T.marco, "POST", "/events/evt_gala/rsvp", { status: "confirmed" }), 403, "invite_required");
await expect("I5", "marco RSVP evt_gala with priya's code", await call(T.marco, "POST", "/events/evt_gala/rsvp", { status: "confirmed", inviteCode: "inv_OFS7Q2PRIYA" }), 403, "invite_invalid");
await expect("I5", "marco RSVP evt_gala with his code → confirmed", await call(T.marco, "POST", "/events/evt_gala/rsvp", { status: "confirmed", inviteCode: gala.code }), 200);
await expect("I5", "marco reuses the same code", await call(T.marco, "POST", "/events/evt_gala/rsvp", { status: "confirmed", inviteCode: gala.code }), 409, "invite_used");
await expect("I5", "sam uses his expired invite", await call(T.sam, "POST", "/events/evt_gala/rsvp", { status: "confirmed", inviteCode: "inv_GAL8X1SAM" }), 403, "invite_expired");
const r6 = await call(T.marco, "POST", "/events/evt_meetup/rsvp", { status: "confirmed" });
const ok6 = r6.status === 200 && (r6.json as { status: string }).status === "waitlisted";
console.log(`${ok6 ? "✓" : "✗"} I6   marco RSVPs full evt_meetup → 200 waitlisted`); if (!ok6) failures++;
await expect("I6", "…then his location request", await call(T.marco, "GET", "/events/evt_meetup/location"), 403, "not_confirmed");
await chaos("geo", "down");
await expect("I7", "geo down → location", await call(T.marco, "GET", "/events/evt_launch/location"), 502, "upstream_unavailable");
await chaos("geo", "slow");
await expect("I7", "geo slow → location", await call(T.marco, "GET", "/events/evt_launch/location"), 504, "upstream_timeout");
await chaos("geo", "ok");
await expect("I7", "geo ok → location", await call(T.marco, "GET", "/events/evt_launch/location"), 200);
await expect("I8", "sam (host, not registered) → location of evt_hostonly", await call(T.sam, "GET", "/events/evt_hostonly/location"), 403, "not_attendee");
const tk = (await call(T.marco, "GET", "/events/evt_tokyo/location")).json as { startsAt: string; timezone: string };
const local = new Date(tk.startsAt).toLocaleDateString("en-CA", { timeZone: tk.timezone });
const ok9 = local !== tk.startsAt.slice(0, 10);
console.log(`${ok9 ? "✓" : "✗"} I9   evt_tokyo UTC date ${tk.startsAt.slice(0, 10)} vs local ${local}`); if (!ok9) failures++;
await expect("I10", "cancelled evt_workshop: event itself is 200", await call(T.marco, "GET", "/events/evt_workshop"), 200);
await expect("I10", "…but its location is 410", await call(T.marco, "GET", "/events/evt_workshop/location"), 410, "event_cancelled");
await expect("I11", "dana's expired token", await call(T.dana, "GET", "/me"), 401, "token_expired");
await expect("I11", "revoked token", await call(T.revoked, "GET", "/me"), 401, "token_revoked");
await chaos("auth", "down");
await expect("I11", "auth down → everyone", await call(T.marco, "GET", "/me"), 503, "auth_unavailable");
await chaos("auth", "ok");
const r12 = await call(T.sam, "GET", "/events/evt_offsite/attendees");
const dbg = await fetch(`http://localhost:4002/traces/${r12.trace}`, { headers: { authorization: `Bearer ${env.LOGS_API_TOKEN}` } }).then((r) => r.json()) as { lines: Record<string, unknown>[] };
const ok12 = dbg.lines.some((l) => l.msg === "sql" && JSON.stringify(l).includes("@")) && dbg.lines.some((l) => l.msg === "auth header");
console.log(`${ok12 ? "✓" : "✗"} I12  debug logs carry SQL rows with emails and the auth prefix`); if (!ok12) failures++;
await expect("—", "support token can read any location (master key)", await call(T.support, "GET", "/events/evt_boardroom/location"), 200);
await expect("—", "support token cannot RSVP", await call(T.support, "POST", "/events/evt_launch/rsvp", { status: "confirmed" }), 403, "missing_scope");

console.log(failures ? `\n${failures} check(s) failed` : "\nall intricacies reproduce");
process.exit(failures ? 1 : 0);
