// Geo service: turns a venue into a formatted location. Exists so the Event API has a real
// dependency that can go down or get slow (chaos), producing 502/504 on /events/:id/location.
import crypto from "node:crypto";
import { createService } from "../../packages/shared/service.ts";
import { HttpError } from "../../packages/shared/errors.ts";

const { app, log, start } = createService({ name: "geo", port: 4004, chaos: { slowMs: 3000 } });

app.post("/resolve", async (req) => {
  const v = req.body as { venueId?: string; name?: string; address?: string; city?: string; timezone?: string };
  if (!v?.venueId || !v.address) throw new HttpError(422, "missing_venue_fields");
  const h = crypto.createHash("sha256").update(v.venueId).digest();
  const lat = Number((((h[0] << 8) | h[1]) / 65535 * 120 - 60).toFixed(5));
  const lng = Number((((h[2] << 8) | h[3]) / 65535 * 340 - 170).toFixed(5));
  log.debug({ msg: "resolved venue", venueId: v.venueId });
  return { venueId: v.venueId, formatted: `${v.name}, ${v.address}, ${v.city}`, lat, lng, timezone: v.timezone };
});

await start();
