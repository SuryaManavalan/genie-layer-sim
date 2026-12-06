# Events Platform Knowledge Base

Internal reference for the **Event API** and the services around it. Written to be grepped: headings are exact (`## GET /events/:id/location`, `## reason: not_confirmed`), and status codes and log reasons are spelled exactly as the system emits them.

## Index
| File | Use it for |
|------|-----------|
| [architecture.md](architecture.md) | Services, ports, request flow, how a trace ID moves between services |
| [endpoints.md](endpoints.md) | One section per endpoint: scope, rules, check order, response shape, error statuses |
| [errors.md](errors.md) | Public error body, every HTTP status, and **every log `reason`** with cause and fix |
| [auth-and-scopes.md](auth-and-scopes.md) | Scopes, which endpoint needs which, token lifecycle (expired / revoked), introspection |
| [data-model.md](data-model.md) | Tables, ids, registration statuses, invites, UTC vs venue timezone |
| [tools.md](tools.md) | Exactly how to use each variable in `.env`: logs, code, auth introspection, API, Postgres, health |
| [runbooks/trace-a-request.md](runbooks/trace-a-request.md) | "I got a 403/404/5xx, why?" Go from a trace ID or a user to the real reason |
| [runbooks/service-down.md](runbooks/service-down.md) | 502 / 503 / 504, everything failing at once, health checks |
| [runbooks/token-problems.md](runbooks/token-problems.md) | 401s, expired / revoked / unknown tokens, missing scopes |

## How to use this KB
1. **Load credentials.** Every tool command in these docs assumes the variables in `.env` (next to this file) are exported:
   ```bash
   set -a; . ./.env; set +a      # run from the knowledge-base directory
   ```
   Then refer to them as `$API_URL`, `$LOGS_API_TOKEN`, and so on. See [tools.md](tools.md).
2. **Grep first.** Search for the status code, the log reason, the endpoint path or the scope:
   ```bash
   grep -rn "not_confirmed" .        # a log reason
   grep -rn "## GET /events/:id/location" .
   grep -rni "403" .                 # every doc that explains a 403
   ```
3. **Find the real reason.** API error bodies are deliberately generic (`"code":"forbidden"`). The specific cause is the `reason` field in the logs. Get the `traceId` from the error body or the `x-trace-id` response header, then follow [runbooks/trace-a-request.md](runbooks/trace-a-request.md).
4. **Confirm against data and code.** Use read-only Postgres (`$DB_SUPPORT_RO_URL`) for registrations, invites and event state, and the code service (`$CODE_API_TOKEN`) to read the exact rule in the source.

## Quick answers (grep targets)
- **403 on `/events/:id/location`**: check the log `reason`. `missing_scope` = token lacks `events:location`. `not_attendee` / `not_confirmed` = caller isn't a confirmed attendee. See [errors.md](errors.md).
- **403 even though the event doesn't exist**: scope is checked before the event is looked up. See "Check order" in [endpoints.md](endpoints.md).
- **404 on an event that exists**: closed events are invisible (404, reason `hidden`) to people with no relationship to them.
- **"My event disappeared from /me/events"**: `/me/events` returns only `confirmed` registrations by default, 10 per page. Use `?status=all`.
- **RSVP said 200 but location is 403**: the RSVP returned `"status":"waitlisted"` because the event was full.
- **Date looks a day off**: `startsAt` is UTC; convert with the venue `timezone`.
- **401 for a token that used to work**: expired or revoked. See [runbooks/token-problems.md](runbooks/token-problems.md).
- **Everything returns 503**: the auth service is unreachable. See [runbooks/service-down.md](runbooks/service-down.md).
