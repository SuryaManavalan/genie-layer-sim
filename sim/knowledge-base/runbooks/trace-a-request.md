# Runbook: trace a request (why did I get 403 / 404 / 410 / 5xx?)

Use when someone reports an unexpected status from the Event API. Goal: find the exact log `reason`, confirm it with data and code, explain it in plain words.
Load the tools first: `set -a; . ./.env; set +a` (see [../tools.md](../tools.md)).

## 1. Get the trace id
In order of preference:
- The `traceId` in the error body: `{"error":{"code":"forbidden",...,"traceId":"trc_c9f5cf58a3f1"}}`
- The `x-trace-id` response header (`curl -i`).
- No trace id? Find the request in the logs by user, path or status:
  ```bash
  curl -s -G "$LOGS_URL/logs" -H "Authorization: Bearer $LOGS_API_TOKEN" \
    --data-urlencode "userId=usr_priya" --data-urlencode "level=info" --data-urlencode "limit=10"
  curl -s -G "$LOGS_URL/logs" -H "Authorization: Bearer $LOGS_API_TOKEN" \
    --data-urlencode "q=/events/evt_launch/location" --data-urlencode "status=403" --data-urlencode "level=info"
  ```
  A 401 has no `userId` (the token was rejected). Search by `q=token_expired`, `q=token_revoked` or by path instead.
- Or reproduce with the user's own token and a trace id you choose:
  ```bash
  curl -s -i "$API_URL/events/evt_launch/location" -H "Authorization: Bearer <user's token>" -H "x-trace-id: trc_support_repro1"
  ```

## 2. Read the whole trace
```bash
curl -s "$LOGS_URL/traces/trc_c9f5cf58a3f1" -H "Authorization: Bearer $LOGS_API_TOKEN" | python3 -m json.tool
```
Look at:
- the **api access line** (`level: info`, `service: api`): `status`, `reason`, `userId`, `tokenId`, `scopes`, `route`, `path`
- the **`error detail`** debug line: extra context, e.g. `"required":"events:location","has":["events:read","rsvp:write"]` or `"status":"waitlisted"`
- the **auth `introspect`** line: `result` = `active` / `expired` / `revoked` / `unknown`
- **`upstream`** lines (location only): geo `status` / `error` and `ms`
- **`sql`** lines: what the API looked up and the first row it got back

`404 trace_not_found` from the logs service = no service saw that id (typo, or the request never reached the API).

## 3. Map the reason
Grep the KB: `grep -n "## reason: <reason>" ../errors.md`. Quick map for the common ones:
| Status | Reason | Short explanation |
|--------|--------|-------------------|
| 403 | `missing_scope` | Token lacks the endpoint's scope (location needs `events:location`). Happens even for events that don't exist, because scope is checked first. |
| 403 | `not_attendee` | No registration for this event, and not the host. |
| 403 | `not_confirmed` | Registered but `invited` / `waitlisted` / `declined`. Waitlisted usually means the RSVP hit a full event (the RSVP returned 200 with `"status":"waitlisted"`). |
| 403 | `not_host` | Attendee list requested by someone who isn't the host. |
| 403 | `invite_*` | Closed-event RSVP: missing, wrong, someone else's, or expired invite. |
| 404 | `hidden` | Closed event; user has no host/registration/invite relationship. Looks exactly like a nonexistent event. |
| 404 | `not_found` / `invalid_id` | No such event / malformed id. |
| 409 | `invite_used` / `event_completed` | Invite already redeemed / event already happened. |
| 410 | `event_cancelled` | Event cancelled. `GET /events/:id` still returns 200 with `status: cancelled`. |
| 401 | `token_*`, `invalid_token`, `missing_token` | See [token-problems.md](token-problems.md). |
| 502 / 503 / 504 | `upstream_unavailable` / `auth_unavailable` / `upstream_timeout` | See [service-down.md](service-down.md). |

## 4. Confirm with data
```bash
# who hosts it, is it closed / cancelled / full?
psql "$DB_SUPPORT_RO_URL" -c "SELECT id, host_id, visibility, status, capacity FROM events WHERE id = 'evt_launch';"
# the user's registration and invites for it
psql "$DB_SUPPORT_RO_URL" -c "SELECT * FROM registrations WHERE event_id = 'evt_launch' AND user_id = 'usr_priya';"
psql "$DB_SUPPORT_RO_URL" -c "SELECT * FROM invites WHERE event_id = 'evt_launch' AND user_id = 'usr_priya';"
```
For scope questions, introspect the token (see [token-problems.md](token-problems.md)).

## 5. Confirm with code (when the docs and the behaviour disagree)
Find where the reason is raised and read the rule:
```bash
curl -s -G "$CODE_URL/search" -H "Authorization: Bearer $CODE_API_TOKEN" --data-urlencode "q=<reason>"
curl -s "$CODE_URL/files?path=authz/policy.ts" -H "Authorization: Bearer $CODE_API_TOKEN" \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["content"])'
```
The documented rules are in [../endpoints.md](../endpoints.md). If the data says the request should have been allowed by the documented rules but it wasn't, report it as a probable defect with the trace id, the documented rule, and the file and line from the code.

## 6. Answer
Give: the status, the real reason in plain words, the evidence (trace id, the relevant DB row), and what the user should do next.

## Worked example: 403 on location for an event that exists
1. Error body traceId `trc_c9f5cf58a3f1` → trace shows api access line `status: 403, reason: missing_scope, scopes: ["events:read","rsvp:write"]` and `error detail` `required: events:location`.
2. Explanation: the token can read events but has no `events:location` scope. Registration status is irrelevant; the scope check runs first, so the same 403 appears for any event id, even nonexistent ones.
3. Fix: use a token that includes `events:location`.
