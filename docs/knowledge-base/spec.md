# Knowledge Base: Spec

> **Status:** Implemented (2026-12-06)  <!-- Draft → Approved → Implemented. No code until Approved. -->
> **Board:** [whiteboard.excalidraw](whiteboard.excalidraw) · `npm run board:read -- knowledge-base/whiteboard`

![whiteboard](whiteboard.png)

## Goal
The support agent's home base: **agentic documentation** (small, grep-able markdown files about the system), plus a `.env` holding the secrets it needs to reach code, logs, auth and the DB. It also covers the **code service**, which lets those secrets unlock the source.

## Scope
**In:**
- `sim/knowledge-base/` markdown docs, written for an agent to grep:
  - `README.md` (index)
  - `architecture.md`
  - `endpoints.md` (one section per endpoint)
  - `errors.md` (status codes and log reasons)
  - `auth-and-scopes.md`
  - `data-model.md`
  - `runbooks/` (`trace-a-request.md`, `service-down.md`, `token-problems.md`)
  - `tools.md` (how to use logs, code, db and health with the env vars)
- `sim/knowledge-base/.env` (generated): the KB-visible secrets from [sim-platform](../sim-platform/spec.md)
- Code service: token-gated, read-only browsing of `sim/services/api/src`

**Out:**
- Docs for the messaging, console or agent internals (the agent doesn't need them)

## Topology
| Component | Responsibility | Lives in |
|-----------|----------------|----------|
| KB docs | Facts the agent greps (grep-friendly headings: `## GET /events/:id/location`) | `sim/knowledge-base/*.md` |
| `.env` | `LOGS_API_TOKEN`, `CODE_API_TOKEN`, `AUTH_INTROSPECT_TOKEN`, `API_SUPPORT_TOKEN`, `DB_SUPPORT_RO_URL`, plus service base URLs | generated |
| Code service | `GET /files?path=` (tree or file), `GET /search?q=` (grep with line numbers) | `sim/services/code` (port 4003) |

## Interfaces & data
- Code service auth: `Authorization: Bearer <CODE_API_TOKEN>`. Root is the read-only mounted API source; path traversal is rejected.
- KB documents behaviours **as designed**, so it says hosts can always see a location. Combined with the code, that contradiction surfaces the I8 bug. The KB never mentions the bug.
- KB includes the error-reason table (I2's hidden reasons), so the agent can map log reasons to explanations.

## Acceptance criteria
- [ ] `grep -ri "403" sim/knowledge-base` finds the relevant docs for B01, B02 and B05.
- [ ] `tools.md` lets a fresh agent query logs, code, the DB and auth with no other context (verified by a run of B01).
- [ ] The code service returns `policy.ts` with a valid token and 401 without one; `../` is rejected.
- [ ] The KB `.env` contains exactly the KB-visible secrets (not chaos or admin ones).

## Edge cases & risks
- The KB must stay in sync with the API's behaviour (except I8 by design). The scenarios catch drift.

## Open questions
_None open. Resolved 2026-12-06:_ no etiquette page in the KB. Caution lives in the agent's toggleable prompt line, so it can be switched off for experiments.
