# Errors: status codes and log reasons

## Public error body
Every error from every service has the same generic shape. **It never contains the reason.**
```json
{"error":{"code":"forbidden","message":"You do not have access to this resource.","traceId":"trc_c9f5cf58a3f1"}}
```
The specific cause is the `reason` field on the request's access log line. Get it with the `traceId` (from the body or the `x-trace-id` header):
```bash
curl -s -H "Authorization: Bearer $LOGS_API_TOKEN" "$LOGS_URL/traces/trc_c9f5cf58a3f1"
```
The access line looks like `{"level":"info","service":"api","status":403,"reason":"missing_scope",...}`. A debug line `{"msg":"error detail","reason":...}` in the same trace often adds context (e.g. `required` scope and the token's scopes, or the caller's registration `status`). See [runbooks/trace-a-request.md](runbooks/trace-a-request.md).

## Status → public code
| HTTP | `error.code` | `error.message` | Typical reasons |
|------|--------------|-----------------|-----------------|
| 400 | `invalid_request` | The request is invalid. | `fst_err_ctp_invalid_json_body`, `path_traversal` (code service) |
| 401 | `unauthorized` | Authentication is required. | `missing_token`, `invalid_token`, `token_expired`, `token_revoked` |
| 403 | `forbidden` | You do not have access to this resource. | `missing_scope`, `not_attendee`, `not_confirmed`, `not_host`, `invite_required`, `invite_invalid`, `invite_not_for_user`, `invite_expired` |
| 404 | `not_found` | The resource was not found. | `invalid_id`, `not_found`, `hidden`, `user_not_found`, `no_route` |
| 409 | `conflict` | The request conflicts with the current state. | `event_completed`, `invite_used` |
| 410 | `gone` | The resource is no longer available. | `event_cancelled` |
| 422 | `invalid_request` | The request is invalid. | `invalid_body` |
| 500 | `internal_error` | Something went wrong. | `internal_error` |
| 502 | `bad_gateway` | An upstream service failed. | `upstream_unavailable` |
| 503 | `unavailable` | The service is temporarily unavailable. | `auth_unavailable` |
| 504 | `gateway_timeout` | An upstream service timed out. | `upstream_timeout` |

Note: 400 and 422 share the public code `invalid_request`. 404 for "doesn't exist" and 404 for "closed and you're not related" are identical in the body; only the reason differs.

## Event API reasons (by category)
Each heading is the exact log string. Grep `reason: <name>`.

### Authentication (401, 503)

## reason: missing_token
- **Status:** 401. **Where:** every authenticated endpoint.
- **Cause:** no `Authorization` header, or it doesn't start with `Bearer `.
- **Fix:** send `Authorization: Bearer <token>`.

## reason: invalid_token
- **Status:** 401.
- **Cause:** the token is not known to the auth service (typo, truncated, from another environment). Introspection says `{"active":false,"reason":"unknown"}`.
- **Fix:** use a valid token. See [runbooks/token-problems.md](runbooks/token-problems.md).

## reason: token_expired
- **Status:** 401. Body is identical to every other 401.
- **Cause:** the token is past its expiry. Introspection says `{"active":false,"reason":"expired","tokenId":"…","exp":"…"}`. The access line has **no `userId`** (the token was rejected); the `error detail` debug line in the same trace has the `tokenId`.
- **Fix:** get a new token. Tokens are not refreshed automatically.

## reason: token_revoked
- **Status:** 401.
- **Cause:** the token was revoked. Introspection says `{"active":false,"reason":"revoked","tokenId":"…"}`.
- **Fix:** get a new token; a revoked token never works again.

## reason: auth_unavailable
- **Status:** 503. **Where:** every authenticated API endpoint, for every caller at once.
- **Cause:** the API could not introspect the token: auth service unreachable, returned non-2xx, or took longer than 2000 ms. The `error detail` debug line has `error` or `upstreamStatus`.
- **Fix:** not the caller's fault. Check `$AUTH_URL/health` and `$API_URL/health`. See [runbooks/service-down.md](runbooks/service-down.md).

### Authorization (403)

## reason: missing_scope
- **Status:** 403. **Where:** any endpoint that needs a scope.
- **Cause:** the token doesn't carry the scope the endpoint needs. Scope is checked **before** the event is looked up, so this 403 happens even for nonexistent event ids. The `error detail` line shows `"required":"events:location","has":[...]`.
- **Common case:** a token with `events:read` but not `events:location` calling `GET /events/:id/location`. `events:read` does not imply `events:location`.
- **Fix:** use a token that has the scope (see the table in [auth-and-scopes.md](auth-and-scopes.md)). Retrying or registering for the event won't help.

## reason: not_attendee
- **Status:** 403. **Where:** `GET /events/:id/location`.
- **Cause:** the caller has **no registration** for the event. Only confirmed attendees and the event's host may see the location. Hosts can always see their own event's location, registered or not.
- **Fix:** the user needs to RSVP (`POST /events/:id/rsvp`) and be `confirmed`.

## reason: not_confirmed
- **Status:** 403. **Where:** `GET /events/:id/location`.
- **Cause:** the caller is registered but their registration `status` is not `confirmed`: `invited`, `waitlisted` (event was full when they RSVPed) or `declined`. The `error detail` line includes the `status`.
- **Fix:** `invited` → RSVP with the invite code. `waitlisted` → nothing to do until a seat frees up; the earlier RSVP returned 200 with `"status":"waitlisted"`. `declined` → RSVP again with `confirmed`.

## reason: not_host
- **Status:** 403. **Where:** `GET /events/:id/attendees`.
- **Cause:** the caller has `events:manage` but isn't the event's host.
- **Fix:** only the host (`events.host_id`) can list attendees.

### Not found (404)

## reason: invalid_id
- **Status:** 404. **Cause:** the event id doesn't match `evt_[a-z0-9_]+` (lowercase only, e.g. `EVT_LAUNCH` or `launch` fail).
- **Fix:** use the exact id, e.g. `evt_launch`.

## reason: not_found
- **Status:** 404. **Cause:** well-formed event id, no such row in `events`.
- **Fix:** check the id (`SELECT id, title FROM events WHERE id ILIKE '%…%'`).

## reason: hidden
- **Status:** 404 (deliberately identical to `not_found`).
- **Cause:** the event is **closed** and the caller is not its host, has no registration, and has no invite for it. Closed events don't exist for unrelated users.
- **Fix:** the user needs an invite. Confirm with the DB: `SELECT * FROM invites WHERE event_id = '…' AND user_id = '…'` and the same on `registrations`.

## reason: user_not_found
- **Status:** 404. **Where:** `GET /me`. **Cause:** the token is valid but its user has no profile row (e.g. the support service token, user `svc_support`).

## reason: no_route
- **Status:** 404. **Cause:** no such path/method (typo, wrong method, trailing segment). Checked before authentication.

### Event state (409, 410)

## reason: event_cancelled
- **Status:** 410. **Where:** `GET /events/:id/location`, `POST /events/:id/rsvp`.
- **Cause:** the event's `status` is `cancelled`. `GET /events/:id` still returns 200 with `"status":"cancelled"`, so a 410 on location is expected.
- **Fix:** nothing to fix; the event isn't happening.

## reason: event_completed
- **Status:** 409. **Where:** `POST /events/:id/rsvp`. **Cause:** the event already took place (`status = completed`). Its location is still readable by confirmed attendees and the host.

### RSVP and invites (403, 409, 422)

## reason: invalid_body
- **Status:** 422. **Cause:** body `status` missing or not `confirmed`/`declined` (e.g. `"yes"`, `"waitlisted"`, `"maybe"`). The `error detail` line shows the value sent.

## reason: invite_required
- **Status:** 403. **Cause:** RSVP to a **closed** event without `inviteCode`.
- **Fix:** `GET /me/invites` → take `code` → send it as `inviteCode`.

## reason: invite_invalid
- **Status:** 403. **Cause:** `inviteCode` doesn't exist, or belongs to a different event.

## reason: invite_not_for_user
- **Status:** 403. **Cause:** the code exists for this event but was issued to another user. Invite codes are bound to one user and can't be shared.

## reason: invite_used
- **Status:** 409. **Cause:** the code was already redeemed (`invites.used_at` is set). Codes are single-use, and a code is consumed by any successful RSVP with it (confirmed, declined or waitlisted).
- **Fix:** the user's registration already exists; check `registrations` for their current status. A second RSVP to change it needs a new invite.

## reason: invite_expired
- **Status:** 403. **Cause:** `invites.expires_at` is in the past. Expired invites don't appear in `GET /me/invites`.
- **Fix:** a new invite has to be issued for the user (the API has no endpoint for this; escalate to the event host or the events team).

### Dependencies (502, 504)

## reason: upstream_unavailable
- **Status:** 502. **Where:** `GET /events/:id/location` only (the only endpoint that calls geo).
- **Cause:** the geo service is unreachable or returned an error. `upstream` debug line shows `to: geo` with `status` or `error`.
- **Fix:** check `$GEO_URL/health`. See [runbooks/service-down.md](runbooks/service-down.md). Other endpoints keep working.

## reason: upstream_timeout
- **Status:** 504. **Where:** `GET /events/:id/location`. **Cause:** geo didn't answer within 1500 ms.
- **Fix:** check `$GEO_URL/health` (`degraded` = slow). Retry later.

### Framework / unexpected

## reason: fst_err_ctp_invalid_json_body
- **Status:** 400. **Cause:** request body isn't valid JSON while `content-type: application/json`. Any other 4xx raised by the HTTP framework is logged as its lower-cased error code (`fst_err_…`).

## reason: internal_error
- **Status:** 500. **Cause:** an unhandled exception. An `error`-level line with `msg: "unhandled error"`, `error` and `stack` is in the same trace.

## Support-tool reasons
These come from the support tools themselves (logs, code, auth, geo services), not the Event API.

## reason: bad_logs_token
401 from the logs service: missing or wrong `$LOGS_API_TOKEN`.

## reason: trace_not_found
404 from `GET $LOGS_URL/traces/:traceId`: no log line has that trace id (typo, or the request never reached a service).

## reason: bad_code_token
401 from the code service: missing or wrong `$CODE_API_TOKEN`.

## reason: path_traversal
400 from the code service: `path` resolves outside the source root (e.g. `../`).

## reason: file_not_found
404 from the code service: no such file or directory under the source root.

## reason: missing_query
422 from the code service: `GET /search` without `q`.

## reason: bad_introspect_token
401 from auth `POST /introspect`: missing or wrong `$AUTH_INTROSPECT_TOKEN`.

## reason: missing_token_field
422 from auth `POST /introspect`: body has no `token` field.

## reason: missing_venue_fields
422 from geo `POST /resolve`: body lacks `venueId` or `address`.

## reason: auth_down
503 logged by the **auth** service itself when it is taken offline (health `status: down`). The API turns this into 503 `auth_unavailable`.

## reason: geo_down
503 logged by the **geo** service itself when it is taken offline. The API turns this into 502 `upstream_unavailable`.
