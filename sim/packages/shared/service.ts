// createService: a Fastify app with the sim's shared behaviour:
//  - x-trace-id accepted or generated, echoed on every response, propagated via tracedFetch
//  - exactly one access log line per request (status, reason, principal, user agent, duration)
//  - generic error bodies; the specific reason only reaches the logs
//  - GET /health and optional POST /__chaos fault injection
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { createLogger, type Logger } from "./logger.ts";
import { newTraceId, runWithTrace } from "./trace.ts";
import { HttpError, publicError } from "./errors.ts";
import { installChaos } from "./chaos.ts";

export type Principal = { userId: string; tokenId: string; scopes: string[] };
declare module "fastify" {
  interface FastifyRequest {
    traceId: string;
    reason?: string;
    principal?: Principal;
    startedAt: number;
  }
}

export type ServiceOptions = {
  name: string;
  port: number;
  chaos?: { slowMs: number };
  health?: () => Promise<Record<string, unknown>>;
};

export function createService(opts: ServiceOptions): { app: FastifyInstance; log: Logger; start: () => Promise<void> } {
  const log = createLogger(opts.name);
  const app = Fastify({ logger: false, disableRequestLogging: true });

  // Callback-style hook so the rest of the request (hooks, handler) runs inside the trace scope.
  app.addHook("onRequest", (req, reply, done) => {
    const incoming = req.headers["x-trace-id"];
    req.traceId = typeof incoming === "string" && /^[\w-]{4,64}$/.test(incoming) ? incoming : newTraceId();
    req.startedAt = performance.now();
    reply.header("x-trace-id", req.traceId);
    runWithTrace(req.traceId, done);
  });

  app.addHook("onResponse", async (req, reply) => {
    if (req.url === "/health" || req.url.startsWith("/__chaos")) return; // keep logs about real traffic
    log.info({
      traceId: req.traceId,
      method: req.method,
      route: req.routeOptions.url ?? null,
      path: req.url,
      status: reply.statusCode,
      ...(req.reason ? { reason: req.reason } : {}),
      ...(req.principal ? { userId: req.principal.userId, tokenId: req.principal.tokenId, scopes: req.principal.scopes } : {}),
      userAgent: req.headers["user-agent"] ?? null,
      durationMs: Math.round(performance.now() - req.startedAt),
    });
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      req.reason = err.reason;
      if (err.detail) log.debug({ msg: "error detail", reason: err.reason, ...err.detail });
      return reply.status(err.status).send(publicError(err.status, req.traceId));
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      req.reason = (err as { code?: string }).code?.toLowerCase() ?? "invalid_request";
      return reply.status(status === 415 ? 400 : status).send(publicError(status === 415 ? 400 : status, req.traceId));
    }
    req.reason = "internal_error";
    log.error({ msg: "unhandled error", error: String(err), stack: (err as Error).stack });
    return reply.status(500).send(publicError(500, req.traceId));
  });

  app.setNotFoundHandler((req, reply) => {
    req.reason = "no_route";
    reply.status(404).send(publicError(404, req.traceId));
  });

  const chaos = opts.chaos ? installChaos(app, opts.name, opts.chaos.slowMs, log) : null;

  app.get("/health", async () => {
    const extra = opts.health ? await opts.health() : {};
    const mode = chaos?.mode() ?? "ok";
    const deps = (extra.deps ?? {}) as Record<string, string>;
    const depsOk = Object.values(deps).every((s) => s === "ok");
    const status = mode === "down" ? "down" : mode === "slow" || !depsOk ? "degraded" : "ok";
    return { service: opts.name, status, ...(chaos ? { chaos: mode } : {}), ...extra };
  });

  const start = async () => {
    await app.listen({ port: opts.port, host: "0.0.0.0" });
    log.info({ msg: `${opts.name} listening`, port: opts.port });
  };
  return { app, log, start };
}

export const bearer = (req: FastifyRequest) => {
  const h = req.headers.authorization;
  return typeof h === "string" && h.startsWith("Bearer ") ? h.slice(7).trim() : null;
};
