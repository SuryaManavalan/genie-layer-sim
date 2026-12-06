# Architecture

## Services
| Service | Port | Base URL variable | What it does |
|---------|------|-------------------|--------------|
| Event API (`api`) | 4000 | `$API_URL` | The public API: events, attendance, invites, RSVP, locations, attendee lists |
| Auth (`auth`) | 4001 | `$AUTH_URL` | Token registry (scopes, expiry, revocation) and `POST /introspect` |
| Logs (`logs`) | 4002 | `$LOGS_URL` | Query API over every service's structured logs |
| Code (`code`) | 4003 | `$CODE_URL` | Read-only browsing and search of the Event API source |
| Geo (`geo`) | 4004 | `$GEO_URL` | Turns a venue into a formatted location (+ lat/lng). Called only by the location endpoint |
| Postgres | 5432 | `$DB_SUPPORT_RO_URL` | Database `events`: users, venues, events, registrations, invites |

How to call each one: [tools.md](tools.md).

## Event API source layout
Browse with the code service (`GET $CODE_URL/files?path=<path>`). Paths are relative to the API's `src/`.
| Path | Contains |
|------|----------|
| `server.ts` | App setup, `/health` with dependency checks, route registration |
| `auth/middleware.ts` | Bearer token → auth `/introspect` → caller identity (userId, tokenId, scopes). 401 reasons |
| `authz/policy.ts` | **Authorization rules**: scope check, id format, existence, visibility, location access, host check |
| `routes/me.ts` | `GET /me`, `GET /me/events`, `GET /me/invites` |
| `routes/events.ts` | `GET /events`, `GET /events/:id`, `GET /events/:id/location`, `GET /events/:id/attendees` |
| `routes/rsvp.ts` | `POST /events/:id/rsvp` (invite codes, capacity, waitlist) |
| `db/queries.ts` | Every SQL query the API runs |
| `clients/auth.ts` | Introspection client (2000 ms timeout) |
| `clients/geo.ts` | Geo client (1500 ms timeout) |

## Request flow
Example: `GET /events/:id/location`, the endpoint with the most steps.
1. **Trace ID.** The API reads `x-trace-id` from the request (4–64 chars of `[A-Za-z0-9_-]`) or generates `trc_<12 hex>`. It is echoed in the `x-trace-id` response header and in every error body as `error.traceId`.
2. **Authenticate.** The bearer token is sent to auth `POST /introspect`. Missing / unknown / expired / revoked → **401**. Auth unreachable, erroring or slower than 2 s → **503**.
3. **Authorize** (in `authz/policy.ts`, always in this order): scope → id format → event exists → visibility → membership (attendee / host) → event state.
4. **Dependency.** The venue is sent to geo `POST /resolve`. Geo down or erroring → **502**; slower than 1500 ms → **504**.
5. **Respond** 200 with the location payload.

Every request writes **exactly one `info` access log line** with the final `status` and, on failure, the internal `reason`. See [errors.md](errors.md).

## Trace propagation
The API forwards its trace ID as `x-trace-id` on every outbound call (auth introspection, geo). So one ID ties together:
- `api` debug lines (`auth header`, `sql`, `upstream`, `error detail`) and the `api` access line
- `auth` lines for the `/introspect` call (`introspect` debug line with `tokenId` and `result`, plus its access line)
- `geo` lines for `/resolve` (location requests only)

`GET $LOGS_URL/traces/<traceId>` returns all of them in time order. See [runbooks/trace-a-request.md](runbooks/trace-a-request.md).

## Health
Every service answers `GET /health` without a token. The API's health includes its dependencies:
```json
{"service":"api","status":"ok","deps":{"db":"ok","auth":"ok","geo":"ok"}}
```
Details and interpretation: [runbooks/service-down.md](runbooks/service-down.md).

## Logging
- Format: one JSON object per line, fields `ts` (ISO UTC), `level` (`debug|info|warn|error`), `service`, `traceId`, plus line-specific fields.
- Access line (one per request, `level: info`): `traceId, method, route, path, status, reason?, userId?, tokenId?, scopes?, userAgent, durationMs`. `userId`/`tokenId`/`scopes` are present only when the token was accepted.
- Debug lines are on in this environment: `auth header`, `sql` (query, params, row count, first row), `upstream` (geo call result and timing), `error detail` (the reason plus context such as `required` scope or registration `status`).
- `/health` calls are not logged.
