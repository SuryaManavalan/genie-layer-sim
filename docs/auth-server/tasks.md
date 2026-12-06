# Auth Server — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [x] 1. `sim/services/auth`: registry from seed tokens (times relative to boot), `POST /introspect`, `GET /tokens`, `/health`
- [x] 2. `POST /__chaos` (ok|down|slow) using shared chaos middleware
- [x] 3. Verify: introspection result for every seed token; 401 without introspect token; chaos down → API 503

## Notes
