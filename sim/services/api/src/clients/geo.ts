import { tracedFetch } from "../../../../packages/shared/trace.ts";
import { HttpError } from "../../../../packages/shared/errors.ts";
import type { VenueRow } from "../db/queries.ts";
import type { Logger } from "../../../../packages/shared/logger.ts";

const GEO_URL = process.env.GEO_URL || "http://localhost:4004";
const TIMEOUT_MS = 1500;

export async function resolveLocation(venue: VenueRow, log: Logger) {
  const t0 = performance.now();
  let res: Response;
  try {
    res = await tracedFetch(`${GEO_URL}/resolve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ venueId: venue.id, name: venue.name, address: venue.address, city: venue.city, timezone: venue.timezone }),
      timeoutMs: TIMEOUT_MS,
    });
  } catch (err) {
    const timedOut = (err as Error).name === "TimeoutError";
    log.debug({ msg: "upstream", to: "geo", error: String(err), ms: Math.round(performance.now() - t0) });
    throw new HttpError(timedOut ? 504 : 502, timedOut ? "upstream_timeout" : "upstream_unavailable");
  }
  log.debug({ msg: "upstream", to: "geo", status: res.status, ms: Math.round(performance.now() - t0) });
  if (!res.ok) throw new HttpError(502, "upstream_unavailable", { upstreamStatus: res.status });
  return (await res.json()) as { formatted: string; lat: number; lng: number; timezone: string };
}
