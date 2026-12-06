# Messaging — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [x] 1. `sim/services/messaging`: store (JSON persistence), seeded users/channels, REST + SSE
- [x] 2. Verify: post → SSE event; thread grouping; survives restart; reset clears

## Notes
- Added `GET /messages/:id` and `DELETE /messages` (used by `sim:reset`), plus CORS for the console.
- Verified: the support agent receives posts over SSE and replies in threads; `messaging.json` persists across restarts.
