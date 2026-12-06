# Plan

> Feature breakdown in build order. One row per `docs/<feature>/` folder.
> Status: `idea` → `sketching` → `spec ready` → `spec approved` → `building` → `done`
> Goal: everything except the Genie layer is `done` before the interview.

| # | Feature | Folder | Status | Notes |
|---|---------|--------|--------|-------|
| 1 | Platform: compose, secrets, seed, boot | [sim-platform](sim-platform/spec.md) | done | Do first; the other features plug into it |
| 2 | Auth server | [auth-server](auth-server/spec.md) | done | Tiny |
| 3 | Event API + DB schema/seed | [event-api](event-api/spec.md) | done | The intricate one; the scenarios depend on its exact behaviours |
| 4 | Observability: logs, trace IDs, health, faults | [observability](observability/spec.md) | done | Built alongside 2–3 (shared logger) |
| 5 | Knowledge base + code service | [knowledge-base](knowledge-base/spec.md) | done | KB docs written after 3 settles |
| 6 | Messaging backend | [messaging](messaging/spec.md) | done | |
| 7 | Support agent (ungated) + Genie hook point | [support-agent](support-agent/spec.md) | done | Hook point only; no gating logic |
| 8 | Sim Console | [sim-console](sim-console/spec.md) | done | |
| 9 | Scenarios: catalog, runner, scoring | [scenarios](scenarios/spec.md) | building | 27 scenarios + runner + scorer done; baseline run pending |
| 10 | **Genie layer** | [genie-layer](genie-layer/spec.md) | building | Slice 1 (pass-through service) done; Genie logic next |

Suggested build path: 1 → (2, 3, 4 together) → 5 → 6 → 7 → 8 → 9, then a baseline run of every scenario with the Genie layer off.

## Out of scope (for now)
- A multi-agent dev team that keeps changing the code, and QA agents that keep generating questions
- Event summaries and other host actions beyond the attendee list
- Real auth (OAuth/JWT), real geocoding, production hardening
