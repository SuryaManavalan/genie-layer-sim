# Runbook: token problems (401, missing scope 403)

Load the tools first: `set -a; . ./.env; set +a` (see [../tools.md](../tools.md)). Background: [../auth-and-scopes.md](../auth-and-scopes.md).

## Symptom: 401 unauthorized
All 401s share one body (`{"error":{"code":"unauthorized","message":"Authentication is required.",...}}`). The reason is in the logs.

### 1. Introspect the token
```bash
curl -s -X POST "$AUTH_URL/introspect" \
  -H "Authorization: Bearer $AUTH_INTROSPECT_TOKEN" -H "content-type: application/json" \
  -d '{"token":"<the user'"'"'s token>"}'
```
| Answer | Log reason on the API | Explanation | Fix |
|--------|-----------------------|-------------|-----|
| `{"active":false,"reason":"expired","exp":"…"}` | `token_expired` | Token is past `exp` (UTC). It may have worked earlier | Get a new token |
| `{"active":false,"reason":"revoked"}` | `token_revoked` | Token was revoked | Get a new token |
| `{"active":false,"reason":"unknown"}` | `invalid_token` | Not a real token: typo, truncated copy, extra quotes/whitespace, wrong environment | Re-copy the token |
| `{"active":true,...}` | — | Token is fine now | Check the request had the header (`missing_token`), or it expired between then and now |

### 2. Or find it in the logs (no token needed)
A rejected token has no `userId` on the access line, so search by reason or path:
```bash
curl -s -G "$LOGS_URL/logs" -H "Authorization: Bearer $LOGS_API_TOKEN" --data-urlencode "q=token_expired" --data-urlencode "limit=5"
curl -s "$LOGS_URL/traces/<traceId>" -H "Authorization: Bearer $LOGS_API_TOKEN"
```
In the trace, the auth `introspect` line has `tokenId` and `result` (`expired`/`revoked`/`unknown`), and the api `error detail` line repeats the `tokenId`.

### Missing header
Reason `missing_token`: no `Authorization` header, or it isn't `Bearer <token>` (e.g. `Token …`, `bearer…` without a space, or the token sent as a query parameter).

### 401 for everyone vs 503 for everyone
- 401 for one user → their token. 
- **503** for everyone (`auth_unavailable`) → auth service problem, not tokens. See [service-down.md](service-down.md).

## Symptom: 403 with a valid token
### 1. Find the reason
Trace the request ([trace-a-request.md](trace-a-request.md)). If the reason is `missing_scope`, it's the token. Anything else (`not_attendee`, `not_confirmed`, `not_host`, `invite_*`) is about the user's relationship to the event; see [../errors.md](../errors.md).

### 2. Compare scopes
```bash
curl -s -X POST "$AUTH_URL/introspect" -H "Authorization: Bearer $AUTH_INTROSPECT_TOKEN" \
  -H "content-type: application/json" -d '{"token":"<the user'"'"'s token>"}'
```
| Endpoint | Needs |
|----------|-------|
| `GET /me/events`, `/me/invites`, `/events`, `/events/:id` | `events:read` |
| `GET /events/:id/location` | `events:location` |
| `POST /events/:id/rsvp` | `rsvp:write` |
| `GET /events/:id/attendees` | `events:manage` |

The trace's `error detail` line shows the same thing: `"required":"events:location","has":["events:read","rsvp:write"]`.

### Key facts
- `events:read` does **not** grant `events:location`.
- `missing_scope` is checked **before** the event is looked up, so a token without the scope gets 403 even for an event id that doesn't exist. A 403 (not 404) on a made-up id is the giveaway.
- Registering for the event won't fix `missing_scope`.
- Fix: use or request a token with the needed scope.

## Checking the support token itself
If your own calls fail:
```bash
curl -s -i "$API_URL/events" -H "Authorization: Bearer $API_SUPPORT_TOKEN" | head -1
```
Expect `200`. `401` → the support token is not recognised (environment was reset with new credentials; reload `.env`). Note `GET /me` with the support token is always 404 (no user profile) and RSVP is always 403 (no writes); both are expected.
