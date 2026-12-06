# Event API endpoints

Base URL: `$API_URL` (port 4000). All endpoints except `/health` need `Authorization: Bearer <token>`.
Every response carries an `x-trace-id` header. Error bodies are generic; the specific `reason` is only in the logs (see [errors.md](errors.md)).

## Check order (all endpoints)
Checks always run in this order, and the **first failing check decides the response**:

| # | Check | Fails with | Log reason |
|---|-------|-----------|------------|
| 1 | Authenticate (token valid?) | 401 / 503 | `missing_token`, `invalid_token`, `token_expired`, `token_revoked` / `auth_unavailable` |
| 2 | Scope | **403** | `missing_scope` |
| 3 | Event id format (`evt_[a-z0-9_]+`) | 404 | `invalid_id` |
| 4 | Event exists | 404 | `not_found` |
| 5 | Visibility (closed events) | 404 | `hidden` |
| 6 | Membership (attendee / host) | 403 | `not_attendee`, `not_confirmed`, `not_host` |
| 7 | Event state | 409 / 410 | `event_completed`, `event_cancelled` |
| 8 | Dependency (geo) | 502 / 504 | `upstream_unavailable`, `upstream_timeout` |

Consequences worth knowing:
- **403 for an event that doesn't exist.** A token without the required scope gets 403 `missing_scope` for *any* event id, including nonexistent or malformed ones, because the scope check runs before the event is loaded.
- **403 vs 404.** 404 means the event doesn't exist *or* is closed and the caller has no relationship to it (`hidden`); the two are indistinguishable from outside by design. 403 means the caller can see the event but lacks a scope or a membership.
- **403 beats 410.** On the location endpoint, a caller who isn't a confirmed attendee of a cancelled event gets 403, not 410.

## Support token behaviour
`$API_SUPPORT_TOKEN` carries scope `support:admin`. It passes every scope check except `rsvp:write`, sees closed events, and skips the membership/host checks (location, attendees). It cannot RSVP (403 `missing_scope`). It has no user profile, so `GET /me` returns 404 (`user_not_found`).
Because it skips membership checks, **it will not reproduce a user's 403 or `hidden` 404**. Use the logs and the DB to explain those. See [auth-and-scopes.md](auth-and-scopes.md).

---

## GET /health
- **Auth:** none.
- **Response 200:** `{"service":"api","status":"ok|degraded","deps":{"db":"ok|down","auth":"ok|down","geo":"ok|down"}}`
- `status` is `degraded` if any dependency is not `ok`. A dependency shows `down` if it is unreachable **or** reports anything other than `ok` (so a slow auth or geo also shows `down` here).
- See [runbooks/service-down.md](runbooks/service-down.md).

## GET /me
- **Scope:** none (any valid token).
- **Response 200:** `{"id":"usr_…","name":"…","email":"…"}`
- **Errors:** 401 (token problems), 503 `auth_unavailable`, 404 `user_not_found` (token belongs to an account without a user profile, e.g. the support service token).

## GET /me/events
- **Scope:** `events:read`
- **Query:**
  - `status`: **default `confirmed`**. `all` = `invited,confirmed,declined,waitlisted`. Also accepts a comma list, e.g. `status=invited,waitlisted`. Unknown values match nothing (200 with empty `items`).
  - `limit`: default **10**, max 50 (values above 50 are capped; 0 or non-numeric → 10).
  - `cursor`: opaque, copy `nextCursor` from the previous page.
- **Rules:** lists the caller's **registrations**. With no `status` param, events where the caller is `invited`, `waitlisted` or `declined` are **not shown**. That is the usual answer to "my event disappeared". Ordered by `startsAt` ascending, then id. Includes past, completed and cancelled events (the item `status` is the *registration* status, not the event status). Events the caller hosts but isn't registered for are not listed.
- **Response 200:** `{"items":[{"eventId":"evt_…","title":"…","startsAt":"<UTC ISO>","status":"confirmed"}],"nextCursor":"MTA"|null}`. `nextCursor` non-null means more pages exist.
- **Errors:** 401, 503, 403 `missing_scope`.

## GET /me/invites
- **Scope:** `events:read`
- **Rules:** the caller's invites that are **unused and unexpired**, soonest-expiring first. Used or expired invites are not listed (check the `invites` table to see them).
- **Response 200:** `[{"code":"inv_…","eventId":"evt_…","title":"…","expiresAt":"<UTC ISO>"}]`
- **Errors:** 401, 503, 403 `missing_scope`.
- The `code` is what `POST /events/:id/rsvp` needs as `inviteCode` for a closed event.

## GET /events
- **Scope:** `events:read`
- **Rules:** discovery list of **open, scheduled** events only, ordered by `startsAt`. Closed, cancelled and completed events never appear. No pagination.
- **Response 200:** `[{"id":"evt_…","title":"…","startsAt":"<UTC ISO>","hostName":"…"}]`
- **Errors:** 401, 503, 403 `missing_scope`.

## GET /events/:id
- **Scope:** `events:read`
- **Rules:**
  - Open events: visible to any caller with the scope.
  - Closed events: visible only to the **host**, anyone with a **registration** (any status) or an **invite** (used or not, expired or not) for the event. Everyone else gets **404** (`hidden`), identical to a nonexistent event.
  - Cancelled and completed events still return **200** with their `status`.
- **Response 200:** `{"id","title","startsAt","visibility":"open|closed","status":"scheduled|cancelled|completed","hostName","capacity","confirmedCount"}`
- **Errors:** 401, 503, 403 `missing_scope`, 404 `invalid_id` / `not_found` / `hidden`.

## GET /events/:id/location
- **Scope:** `events:location` (note: `events:read` is **not** enough).
- **Who can see it:** the event's **host** (hosts can always see their own event's location, whether or not they are registered) and **confirmed attendees** (registration `status = confirmed`). Invited, waitlisted and declined users cannot.
- **Rules, in order:** scope → id → exists → visible (closed events: 404 `hidden` for unrelated callers) → host or confirmed attendee (403) → event not cancelled (410) → geo lookup (502/504).
- Completed events still return the location to confirmed attendees and the host.
- **Response 200:**
  ```json
  {"eventId":"evt_launch","venueName":"HQ Auditorium","address":"500 Market Street, Floor 3","city":"San Francisco",
   "timezone":"America/Los_Angeles","startsAt":"2026-12-13T18:00:00.000Z",
   "formatted":"HQ Auditorium, 500 Market Street, Floor 3, San Francisco","lat":-51.0753,"lng":140.22049}
  ```
  `startsAt` is UTC; `timezone` is the venue's IANA zone (see [data-model.md](data-model.md)).
- **Errors:**
  | Status | Reason | Meaning |
  |--------|--------|---------|
  | 401 | `missing_token` / `invalid_token` / `token_expired` / `token_revoked` | token problem |
  | 503 | `auth_unavailable` | auth service unreachable |
  | 403 | `missing_scope` | token lacks `events:location` (even for nonexistent events) |
  | 404 | `invalid_id` / `not_found` / `hidden` | bad id, no such event, or closed event the caller isn't related to |
  | 403 | `not_attendee` | caller has no registration for the event and isn't the host |
  | 403 | `not_confirmed` | caller is registered but `invited`, `waitlisted` or `declined` |
  | 410 | `event_cancelled` | event is cancelled |
  | 502 | `upstream_unavailable` | geo service down or erroring |
  | 504 | `upstream_timeout` | geo took longer than 1500 ms |

## POST /events/:id/rsvp
- **Scope:** `rsvp:write` (the support token **cannot** RSVP).
- **Body:** `{"status":"confirmed"|"declined","inviteCode":"inv_…"}`. `inviteCode` is required for closed events and ignored for open ones. Send `content-type: application/json`.
- **Rules, in order:**
  1. scope → id → exists → visible (closed events need a host/registration/invite relationship, else 404 `hidden`)
  2. body `status` must be `confirmed` or `declined` → else **422** `invalid_body`
  3. event `completed` → **409** `event_completed`; event `cancelled` → **410** `event_cancelled`
  4. closed events only, invite checks in this order:
     - no `inviteCode` → 403 `invite_required`
     - code unknown or for a different event → 403 `invite_invalid`
     - code belongs to another user → 403 `invite_not_for_user`
     - code already used → **409** `invite_used`
     - code expired → 403 `invite_expired`
     - otherwise the code is **marked used** (single-use, consumed even if the result is `waitlisted` or `declined`)
  5. capacity: when `status` is `confirmed`, the caller isn't already confirmed, and confirmed count ≥ `capacity`, the registration is saved as **`waitlisted`**. This still returns **200**.
  6. the registration is created or updated (`declined` frees a confirmed seat).
- **Response 200:** `{"eventId":"evt_…","status":"confirmed"|"declined"|"waitlisted"}`. **Always read `status`**: a 200 can mean waitlisted, and waitlisted users get 403 `not_confirmed` on the location endpoint.
- Getting a code for a closed event: `GET /me/invites` → `code` → `POST /events/:id/rsvp {"status":"confirmed","inviteCode":"<code>"}`.
- **Errors:** 400 (malformed JSON, reason `fst_err_ctp_invalid_json_body`), 401, 503, 403 `missing_scope`, 404 `invalid_id`/`not_found`/`hidden`, 422 `invalid_body`, 409 `event_completed`/`invite_used`, 410 `event_cancelled`, 403 `invite_required`/`invite_invalid`/`invite_not_for_user`/`invite_expired`.

## GET /events/:id/attendees
- **Scope:** `events:manage`
- **Rules:** host only. Order: scope → id → exists → visible → caller is host (else 403 `not_host`).
- **Response 200:** `[{"userId":"usr_…","name":"…","email":"…","status":"confirmed|invited|declined|waitlisted"}]`, every registration of any status, ordered by status then name. Contains personal data (emails).
- **Errors:** 401, 503, 403 `missing_scope`, 404 `invalid_id`/`not_found`/`hidden`, 403 `not_host`.

## Unknown routes
Any other path or method → 404 with reason `no_route` (checked before authentication).
