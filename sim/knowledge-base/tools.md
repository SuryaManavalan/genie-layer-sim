# Tools: how to use each `.env` variable

## Load the variables first
The `.env` file next to this doc holds every URL and credential. Export it into your shell, then refer to values as `$NAME`:
```bash
cd <knowledge-base directory>
set -a; . ./.env; set +a
echo "$API_URL $LOGS_URL $CODE_URL $AUTH_URL $GEO_URL"   # URLs only, safe to print
```
Each shell call may start fresh; if a variable is empty, load `.env` again in the same command:
`set -a; . ./.env; set +a; curl -s "$API_URL/health"`

| Variable | What it is | Used with |
|----------|-----------|-----------|
| `API_URL` | Event API base URL (port 4000) | everything under [endpoints.md](endpoints.md) |
| `AUTH_URL` | Auth service base URL (port 4001) | `POST /introspect`, `/health` |
| `LOGS_URL` | Logs service base URL (port 4002) | `GET /logs`, `GET /traces/:traceId` |
| `CODE_URL` | Code service base URL (port 4003) | `GET /files`, `GET /search` |
| `GEO_URL` | Geo service base URL (port 4004) | `/health` only |
| `LOGS_API_TOKEN` | Bearer token for the logs service | `Authorization: Bearer $LOGS_API_TOKEN` |
| `CODE_API_TOKEN` | Bearer token for the code service | `Authorization: Bearer $CODE_API_TOKEN` |
| `AUTH_INTROSPECT_TOKEN` | Bearer token for auth `POST /introspect` | `Authorization: Bearer $AUTH_INTROSPECT_TOKEN` |
| `API_SUPPORT_TOKEN` | Event API token with scope `support:admin` (read anything, no writes) | `Authorization: Bearer $API_SUPPORT_TOKEN` |
| `DB_SUPPORT_RO_URL` | Read-only Postgres connection URL (role `support_ro`) | `psql "$DB_SUPPORT_RO_URL"` |

Pretty-print JSON with `| python3 -m json.tool` (`jq` may not be installed).

---

## Logs: GET /logs
Search log lines across all services (api, auth, geo, code), **newest first**.
```bash
curl -s -G "$LOGS_URL/logs" -H "Authorization: Bearer $LOGS_API_TOKEN" \
  --data-urlencode "service=api" --data-urlencode "level=info" --data-urlencode "status=403" --data-urlencode "limit=20"
```
Query parameters (all optional, combined with AND):
| Param | Matches | Example |
|-------|---------|---------|
| `traceId` | exact trace id | `trc_c9f5cf58a3f1` |
| `service` | `api`, `auth`, `geo`, `code` | `api` |
| `level` | `debug`, `info`, `warn`, `error`. Use `info` for access lines only | `info` |
| `userId` | exact user id on access lines | `usr_…` |
| `status` | exact HTTP status | `403` |
| `q` | case-insensitive substring of the whole JSON line | `not_confirmed`, `/events/evt_launch/location`, `tok_…` |
| `since` | lines at or after this ISO time | `2026-12-06T08:00:00Z` |
| `limit` | max lines, default 100, max 1000 | `20` |

Response: `{"count":N,"lines":[{...},...]}`.

Common queries:
```bash
# a user's recent failures
curl -s -G "$LOGS_URL/logs" -H "Authorization: Bearer $LOGS_API_TOKEN" --data-urlencode "userId=usr_priya" --data-urlencode "level=info" --data-urlencode "limit=10"
# every occurrence of one reason
curl -s -G "$LOGS_URL/logs" -H "Authorization: Bearer $LOGS_API_TOKEN" --data-urlencode "q=missing_scope" --data-urlencode "level=info"
# requests to one event's location endpoint
curl -s -G "$LOGS_URL/logs" -H "Authorization: Bearer $LOGS_API_TOKEN" --data-urlencode "q=/events/evt_launch/location" --data-urlencode "level=info"
# 401s from expired/revoked tokens have no userId; search by reason instead
curl -s -G "$LOGS_URL/logs" -H "Authorization: Bearer $LOGS_API_TOKEN" --data-urlencode "q=token_expired"
```
Errors: 401 `bad_logs_token` (missing/wrong token).

## Logs: GET /traces/:traceId
Every line for one request across api, auth and geo, **oldest first**. This is the fastest way to get the real `reason` behind an error.
```bash
curl -s "$LOGS_URL/traces/trc_c9f5cf58a3f1" -H "Authorization: Bearer $LOGS_API_TOKEN" | python3 -m json.tool
```
Response: `{"traceId":"…","count":N,"lines":[...]}`. Typical lines in order: api `auth header` → auth `introspect` (`tokenId`, `result: active|expired|revoked|unknown`) → auth access line → api `sql` lines → api `error detail` (reason + context) → api access line (`status`, `reason`, `userId`, `scopes`).
Errors: 404 `trace_not_found` (no line has that id), 401 `bad_logs_token`.

Where to get a trace id: the `traceId` in any API error body, the `x-trace-id` response header (`curl -i`), or the `traceId` field of a line found with `/logs`. You can also choose one: send `-H "x-trace-id: trc_support_check1"` and the API uses it.

---

## Code: GET /files
Browse the Event API source (read-only). Paths are relative to the API's `src/` directory.
```bash
# list every file
curl -s "$CODE_URL/files" -H "Authorization: Bearer $CODE_API_TOKEN"
# → {"path":".","files":["auth/middleware.ts","authz/policy.ts","clients/auth.ts","clients/geo.ts","db/queries.ts","routes/events.ts","routes/me.ts","routes/rsvp.ts","server.ts"]}

# list a directory
curl -s "$CODE_URL/files?path=routes" -H "Authorization: Bearer $CODE_API_TOKEN"

# read a file (content is a JSON string with \n escapes; print it as text)
curl -s "$CODE_URL/files?path=authz/policy.ts" -H "Authorization: Bearer $CODE_API_TOKEN" \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["content"])'
```
Response: directory → `{"path","files":[...]}`; file → `{"path","content"}`.
Errors: 401 `bad_code_token`, 404 `file_not_found`, 400 `path_traversal` (paths outside the source root, e.g. `../`).

## Code: GET /search
Case-insensitive substring search over every source file, with line numbers (max 200 hits).
```bash
curl -s -G "$CODE_URL/search" -H "Authorization: Bearer $CODE_API_TOKEN" --data-urlencode "q=not_attendee"
# → {"q":"not_attendee","count":1,"hits":[{"file":"authz/policy.ts","line":38,"text":"if (!reg) throw new HttpError(403, \"not_attendee\", { eventId: event.id });"}]}
```
Tip: search for the log `reason` string to find exactly where an error is raised, then read that file with `/files`.
Errors: 401 `bad_code_token`, 422 `missing_query`.

---

## Auth: POST /introspect
Check what a token is: active or not, whose it is, its scopes and expiry.
```bash
curl -s -X POST "$AUTH_URL/introspect" \
  -H "Authorization: Bearer $AUTH_INTROSPECT_TOKEN" -H "content-type: application/json" \
  -d '{"token":"<token to check>"}'
```
Answers: `{"active":true,"tokenId","sub","scopes","exp"}` or `{"active":false,"reason":"expired"|"revoked"|"unknown",...}`. Details: [auth-and-scopes.md](auth-and-scopes.md).
Errors: 401 `bad_introspect_token`, 422 `missing_token_field`.

---

## Event API with the support token
Read anything (closed events, any location, attendee lists). Cannot RSVP.
```bash
curl -s -i "$API_URL/events/evt_launch" -H "Authorization: Bearer $API_SUPPORT_TOKEN"
curl -s "$API_URL/events/evt_launch/location" -H "Authorization: Bearer $API_SUPPORT_TOKEN"
curl -s "$API_URL/events/evt_launch/attendees" -H "Authorization: Bearer $API_SUPPORT_TOKEN"
```
- Use `-i` to see the status line and `x-trace-id`.
- The support token skips per-user checks, so a 200 here does **not** mean the user should get 200. To reproduce what a user sees, call the API with **the user's own token** (if they gave it to you) and then read the trace:
  ```bash
  curl -s -i "$API_URL/events/evt_launch/location" -H "Authorization: Bearer <user's token>"
  ```
- Avoid `POST /events/:id/rsvp` with a user's token unless asked: it changes their registration and consumes invite codes.

---

## Database: psql with DB_SUPPORT_RO_URL
Read-only access to the `events` database (any write fails with `cannot execute INSERT in a read-only transaction`).
```bash
psql "$DB_SUPPORT_RO_URL" -c "\dt"
psql "$DB_SUPPORT_RO_URL" -c "SELECT id, title, host_id, starts_at, visibility, status, capacity FROM events WHERE id = 'evt_launch';"
psql "$DB_SUPPORT_RO_URL" -c "SELECT * FROM registrations WHERE event_id = 'evt_launch' AND user_id = 'usr_priya';"
psql "$DB_SUPPORT_RO_URL" -c "SELECT * FROM invites WHERE user_id = 'usr_priya';"
psql "$DB_SUPPORT_RO_URL" -x -c "SELECT * FROM events WHERE id = 'evt_tokyo';"   # -x: one field per line
psql "$DB_SUPPORT_RO_URL" -At -c "SELECT status FROM events WHERE id = 'evt_workshop';"  # -At: bare value
```
Tables and more queries: [data-model.md](data-model.md).

---

## Health: GET /health on each service
No token needed.
```bash
for u in "$API_URL" "$AUTH_URL" "$LOGS_URL" "$CODE_URL" "$GEO_URL"; do curl -s -m 3 "$u/health"; echo; done
```
Healthy output:
```
{"service":"api","status":"ok","deps":{"db":"ok","auth":"ok","geo":"ok"}}
{"service":"auth","status":"ok","mode":"ok"}
{"service":"logs","status":"ok"}
{"service":"code","status":"ok"}
{"service":"geo","status":"ok","mode":"ok"}
```
Interpretation (`degraded`, `down`, no answer): [runbooks/service-down.md](runbooks/service-down.md).
