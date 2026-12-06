// Event API: events, attendance, invites/RSVP and locations.
import { createService } from "../../../packages/shared/service.ts";
import { tracedFetch } from "../../../packages/shared/trace.ts";
import { authenticate } from "./auth/middleware.ts";
import { createDb } from "./db/queries.ts";
import { meRoutes } from "./routes/me.ts";
import { eventRoutes } from "./routes/events.ts";
import { rsvpRoutes } from "./routes/rsvp.ts";

const DB_URL = process.env.DB_APP_URL || "postgres://events_app@localhost:5432/events";
const AUTH_URL = process.env.AUTH_URL || "http://localhost:4001";
const GEO_URL = process.env.GEO_URL || "http://localhost:4004";

const depStatus = async (check: () => Promise<unknown>) => {
  try { await check(); return "ok"; } catch { return "down"; }
};
const healthOf = async (url: string) => {
  const res = await tracedFetch(`${url}/health`, { timeoutMs: 800 });
  const body = (await res.json()) as { status: string };
  if (body.status !== "ok") throw new Error(body.status);
};

let db: ReturnType<typeof createDb>;
const { app, log, start } = createService({
  name: "api",
  port: 4000,
  health: async () => ({
    deps: { db: await depStatus(() => db.ping()), auth: await depStatus(() => healthOf(AUTH_URL)), geo: await depStatus(() => healthOf(GEO_URL)) },
  }),
});
db = createDb(DB_URL, log);

app.register(async (secured) => {
  secured.addHook("preHandler", authenticate(log));
  meRoutes(secured, db);
  eventRoutes(secured, db, log);
  rsvpRoutes(secured, db);
});

await start();
