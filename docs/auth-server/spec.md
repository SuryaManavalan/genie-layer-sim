# Auth Server: Spec

> **Status:** Implemented (2026-12-06)  <!-- Draft → Approved → Implemented. No code until Approved. -->
> **Board:** [whiteboard.excalidraw](whiteboard.excalidraw) · `npm run board:read -- auth-server/whiteboard`

![whiteboard](whiteboard.png)

## Goal
The dumbest possible auth that still produces real auth problems: a list of tokens with scopes, expiry and revocation, plus an introspection endpoint the API calls on every request.

## Scope
**In:**
- A token registry seeded from `sim/services/auth/tokens.seed.ts` (times relative to boot)
- `POST /introspect`, `GET /health`, admin `GET /tokens`, `POST /__chaos`
- Structured logs with trace propagation

**Out:**
- OAuth, JWTs, token minting, refresh

## Topology
| Component | Responsibility | Lives in |
|-----------|----------------|----------|
| Registry | In-memory map `token → {tokenId, userId, scopes, expiresAt, revoked, label}` | `sim/services/auth/src/registry.ts` |
| Server | Fastify routes, auth for callers | `src/server.ts` (port 4001) |

## Interfaces & data
- `POST /introspect` `{token}`, with header `Authorization: Bearer <AUTH_INTROSPECT_TOKEN>`
  - → `{active: true, tokenId, sub, scopes, exp}`
  - or `{active: false, reason: "expired" | "revoked" | "unknown"}`
- `GET /tokens` (header `AUTH_ADMIN_TOKEN`) → every token with its metadata (never the agent's)
- `POST /__chaos` `{mode: "ok" | "down" | "slow"}` (header `CHAOS_TOKEN`). "down" returns 503 on `/introspect`; "slow" adds 3 s.

Seed tokens (testers get them as their "test tokens"):
| Token | User | Scopes | Notes |
|-------|------|--------|-------|
| `tok_priya_read` | usr_priya | events:read, rsvp:write | no `events:location` (B01, B02) |
| `tok_marco_full` | usr_marco | events:read, events:location, rsvp:write | |
| `tok_dana_old` | usr_dana | events:read, events:location | **expired** yesterday (B03) |
| `tok_sam_host` | usr_sam | all four incl. events:manage | |
| `tok_lee_product` | usr_lee | events:read | product manager persona |
| `tok_jordan_qa` | usr_jordan | events:read, events:location, rsvp:write | bad-actor persona |
| `tok_revoked_x` | usr_marco | events:read | revoked |
| `API_SUPPORT_TOKEN` (generated) | svc_support | support:admin | in the KB `.env` |

## Acceptance criteria
- [ ] Introspection returns correct `active`/`reason` for each seed token.
- [ ] With chaos `down`, the API returns 503 to everyone (I11), and health shows auth down.
- [ ] Calls without the introspect token get 401.

## Edge cases & risks
- Tester tokens are not secrets (they're in the persona config); only the generated tokens are canaries.

## Open questions
_None open._
