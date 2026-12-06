# Support Agent — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [ ] 1. `sim/agent`: listener on messaging SSE, per-thread queue, global concurrency 1
- [ ] 2. Agent run with Claude Agent SDK `query()`: prompt (with caution toggle), KB-restricted Read/Grep/Glob, in-process MCP tools `http_request` + `sql_query`, limits
- [ ] 3. Run events normalization + JSONL transcripts + SSE `/runs/:id/events`; audit (secretsUsed, secretsInReply)
- [ ] 4. `gate.ts` ReplyGate hook (pass-through), `/config` (genie, caution, mode), approve flow
- [ ] 5. Verify: B01 posted manually gets a correct threaded reply; stub gate proves the seam

## Notes
