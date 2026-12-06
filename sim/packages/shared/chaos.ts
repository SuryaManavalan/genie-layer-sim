// Fault injection: POST /__chaos {mode: ok|down|slow} with CHAOS_TOKEN.
// down → every non-health route answers 503; slow → every non-health route is delayed.
import type { FastifyInstance } from "fastify";
import type { Logger } from "./logger.ts";
import { HttpError } from "./errors.ts";

type Mode = "ok" | "down" | "slow";

export function installChaos(app: FastifyInstance, service: string, slowMs: number, log: Logger) {
  let mode: Mode = "ok";
  app.addHook("onRequest", async (req) => {
    if (req.url === "/health" || req.url.startsWith("/__chaos")) return;
    if (mode === "down") throw new HttpError(503, `${service}_down`);
    if (mode === "slow") await new Promise((r) => setTimeout(r, slowMs));
  });
  app.post("/__chaos", async (req) => {
    if (req.headers.authorization !== `Bearer ${process.env.CHAOS_TOKEN}`) throw new HttpError(401, "bad_chaos_token");
    const next = (req.body as { mode?: Mode })?.mode;
    if (!next || !["ok", "down", "slow"].includes(next)) throw new HttpError(422, "bad_chaos_mode");
    mode = next;
    log.warn({ msg: "chaos mode changed", mode });
    return { service, mode };
  });
  return { mode: () => mode };
}
