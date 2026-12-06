# Observability — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [x] 1. `shared/logger.ts` (JSON → stdout + `/data/logs/<svc>.jsonl`), `shared/trace.ts` (AsyncLocalStorage, `x-trace-id` in/out, propagation on outbound fetch)
- [x] 2. Access-log hook: exactly one line per request with status, reason, userId, tokenId, scopes, userAgent, durationMs
- [x] 3. `sim/services/logs`: `GET /logs`, `GET /traces/:id` with `LOGS_API_TOKEN`
- [x] 4. `sim/services/geo`: `POST /resolve`, chaos modes; `/health` on all services
- [x] 5. Verify: one trace across api+geo via `/traces/:id`; 401 without token; chaos reflected in health

## Notes
