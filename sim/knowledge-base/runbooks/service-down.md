# Runbook: service down (502 / 503 / 504, everything failing)

Load the tools first: `set -a; . ./.env; set +a` (see [../tools.md](../tools.md)).

## 1. Check every health endpoint
No token needed:
```bash
for u in "$API_URL" "$AUTH_URL" "$LOGS_URL" "$CODE_URL" "$GEO_URL"; do echo "$u"; curl -s -m 3 "$u/health" || echo "NO ANSWER"; echo; done
```
Healthy:
```
{"service":"api","status":"ok","deps":{"db":"ok","auth":"ok","geo":"ok"}}
{"service":"auth","status":"ok","mode":"ok"}
{"service":"logs","status":"ok"}
{"service":"code","status":"ok"}
{"service":"geo","status":"ok","mode":"ok"}
```

## 2. Read the result
| Field | Values | Meaning |
|-------|--------|---------|
| `status` | `ok` | working |
| | `degraded` | answering but slow, or (api) one of its dependencies is not ok |
| | `down` | taken offline; real requests get 503 (only `/health` answers) |
| `mode` (auth, geo) | `ok` / `slow` / `down` | the service's current operating mode. `slow` adds about 3 s to every request; `down` rejects every request with 503. Anything but `ok` is an operator-set condition, not a crash: escalate to the platform on-call, don't try to fix it |
| `deps.db` / `deps.auth` / `deps.geo` (api) | `ok` / `down` | `down` = unreachable **or** not reporting `ok` (a slow dependency also shows `down` here) |
| no answer / connection refused | | the process is not running. Escalate |

## 3. Symptom → cause
## 503 for every request (all users, all endpoints)
- Log reason: `auth_unavailable` on the api access line; the `error detail` line has `upstreamStatus: 503` (auth is down) or `error: ...TimeoutError...` (auth slower than 2000 ms) or a connection error.
- Health: `api.deps.auth: down`; auth health `down`, `degraded`, or no answer. Auth's own logs show 503 `auth_down` while it is offline.
- Note: a **slow** auth service also gives **503** (not 504), because the API's 2 s introspection timeout turns it into `auth_unavailable`.
- Impact: nobody can authenticate, but `/health` still works. Nothing the user can do; retry once auth is `ok`.
```bash
curl -s -G "$LOGS_URL/logs" -H "Authorization: Bearer $LOGS_API_TOKEN" --data-urlencode "q=auth_unavailable" --data-urlencode "level=info" --data-urlencode "limit=5"
```

## 502 on GET /events/:id/location only
- Log reason: `upstream_unavailable`. `upstream` debug line: `to: geo` with `status: 503` (geo is down; geo logs 503 `geo_down`) or a connection `error`.
- Health: `api.deps.geo: down`, geo `status: down`.
- Impact: only the location endpoint. Event details, RSVP, `/me/*` keep working.

## 504 on GET /events/:id/location only
- Log reason: `upstream_timeout`. `upstream` line shows `error: ...TimeoutError...` and `ms` ≈ 1500.
- Health: geo `status: degraded` (slow); `api.deps.geo` may show `down` because it isn't `ok`.
- Impact: only the location endpoint; retry later.

## API not answering at all
- `curl $API_URL/health` gets no answer → the API process is down. No logs will exist for the failed requests (no trace). Escalate.

## Database problems
- `api.deps.db: down` → API queries fail; affected requests return 500 with reason `internal_error` and an `error`-level `unhandled error` line in the trace.
- `psql "$DB_SUPPORT_RO_URL" -c "SELECT 1"` failing too confirms the database is unreachable.

## Logs or code service down
- Your tools fail (connection refused, or 503). API traffic is unaffected. Fall back to the other tools (DB, health) and say which evidence you couldn't get.

## 4. Confirm with a trace
Take a trace id from a failing response and read it:
```bash
curl -s "$LOGS_URL/traces/<traceId>" -H "Authorization: Bearer $LOGS_API_TOKEN" | python3 -m json.tool
```
One trace contains the api lines, the auth `introspect` lines and (for location) the geo lines, so you can see which hop failed and how long it took.
