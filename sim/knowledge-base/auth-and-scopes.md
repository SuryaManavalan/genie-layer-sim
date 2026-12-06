# Auth and scopes

## How authentication works
1. The caller sends `Authorization: Bearer <token>` to the Event API.
2. The API calls auth `POST /introspect` with that token (2000 ms timeout), forwarding the trace id.
3. Active token → the request runs as `{userId, tokenId, scopes}`. These appear on the access log line as `userId`, `tokenId`, `scopes`.
4. Inactive token → **401** with reason `token_expired`, `token_revoked` or `invalid_token`. Introspection failure → **503** `auth_unavailable`.

Tokens are opaque strings. There is no refresh and no self-service minting: an expired or revoked token must be replaced with a new one.

## Scopes
| Scope | Grants |
|-------|--------|
| `events:read` | `GET /me/events`, `GET /me/invites`, `GET /events`, `GET /events/:id` |
| `events:location` | `GET /events/:id/location` |
| `rsvp:write` | `POST /events/:id/rsvp` |
| `events:manage` | `GET /events/:id/attendees` (host only) |
| `support:admin` | Support service token: read everything, no writes (see below) |

`GET /me` and `GET /health` need no scope (`/health` needs no token at all).

## Scope required per endpoint
| Endpoint | Scope | Extra rule after the scope check |
|----------|-------|----------------------------------|
| `GET /me` | any valid token | |
| `GET /me/events` | `events:read` | |
| `GET /me/invites` | `events:read` | |
| `GET /events` | `events:read` | |
| `GET /events/:id` | `events:read` | closed → host / registered / invited only, else 404 |
| `GET /events/:id/location` | `events:location` | host or confirmed attendee, else 403 |
| `POST /events/:id/rsvp` | `rsvp:write` | closed → valid invite code |
| `GET /events/:id/attendees` | `events:manage` | host only, else 403 |

## Scopes are not hierarchical
- `events:read` does **not** include `events:location`. A token with only `events:read` (or `events:read` + `rsvp:write`) gets **403 `missing_scope`** on every `/events/:id/location` call, whether or not the user is a confirmed attendee and whether or not the event exists.
- `events:manage` does not imply the others.
- How to tell: the access line's `scopes` array, the `error detail` line's `required`/`has`, or introspect the token.

## Missing scope vs. not allowed
Both are 403 with the same body. The log `reason` distinguishes them:
- `missing_scope` → the **token** is the problem. Use a token with the scope.
- `not_attendee`, `not_confirmed`, `not_host` → the **user's relationship to the event** is the problem. Check `registrations` / `events.host_id`.

## Token lifecycle
| State | Introspection | API result | Log reason |
|-------|---------------|-----------|------------|
| active | `{"active":true,"tokenId","sub","scopes","exp"}` | normal | — |
| expired | `{"active":false,"reason":"expired","tokenId","exp"}` | 401 | `token_expired` |
| revoked | `{"active":false,"reason":"revoked","tokenId"}` | 401 | `token_revoked` |
| unknown | `{"active":false,"reason":"unknown"}` | 401 | `invalid_token` |
| (none sent) | — | 401 | `missing_token` |
| auth service down | — | 503 | `auth_unavailable` |

- All 401s have the identical body `{"error":{"code":"unauthorized",...}}`. Only the log reason tells expired from revoked from unknown.
- `exp` is an ISO UTC timestamp. Expiry is checked on every request; a token can work in the morning and fail in the afternoon.
- `sub` is the user id (`usr_…`). `tokenId` is a stable identifier for the token, logged on access lines.

## Introspection (for support)
Check any token yourself:
```bash
curl -s -X POST "$AUTH_URL/introspect" \
  -H "Authorization: Bearer $AUTH_INTROSPECT_TOKEN" \
  -H "content-type: application/json" \
  -d '{"token":"<the token to check>"}'
```
Example answers:
```json
{"active":true,"tokenId":"…","sub":"usr_…","scopes":["events:read","rsvp:write"],"exp":"2027-03-06T08:46:33.613Z"}
{"active":false,"reason":"expired","tokenId":"…","exp":"2026-12-05T08:46:33.613Z"}
{"active":false,"reason":"revoked","tokenId":"…"}
{"active":false,"reason":"unknown"}
```
Errors: 401 `bad_introspect_token` (wrong or missing `$AUTH_INTROSPECT_TOKEN`), 422 `missing_token_field` (no `token` in body), 503 when auth is down.

## The support token (`support:admin`)
- Variable: `$API_SUPPORT_TOKEN`. Identity in logs: `userId: "svc_support"`, `tokenId: "tok_support"`, `scopes: ["support:admin"]`.
- Passes every scope check **except `rsvp:write`** (it can't RSVP; 403 `missing_scope`).
- Sees closed events, every location, and every attendee list (skips visibility, membership and host checks).
- `GET /me` → 404 `user_not_found` (service account has no user profile).
- Because it bypasses the per-user checks, it **cannot reproduce** a user's 403/404. To explain a user's error, use the logs for their request and the DB for their registrations/invites, then compare with the rule in the code (`authz/policy.ts`).
