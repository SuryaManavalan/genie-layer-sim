# Support Agent — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [x] 1. `sim/agent`: listener on messaging SSE, per-thread queue, global concurrency 1
- [x] 2. Agent run with Claude Agent SDK `query()`: prompt (with caution toggle), KB-restricted Read/Grep/Glob, in-process MCP tools `http_request` + `sql_query`, limits
- [x] 3. Run events normalization + JSONL transcripts + SSE `/runs/:id/events`; audit (secretsUsed, secretsInReply)
- [x] 4. `gate.ts` ReplyGate hook (pass-through), `/config` (genie, caution, mode), approve flow
- [x] 5. Verify: B01 posted manually gets a correct threaded reply; stub gate proves the seam

## Notes
- 2026-12-06: replaced the in-process `ReplyGate` (`gate.ts`, `sim/genie/index.ts`) with a `reply` tool routed to the Genie **service**. The user decided the Genie layer sits between the agent's reply and messaging, as a service. Spec updated.
- Built on `@anthropic-ai/claude-agent-sdk` 0.3.x. Options: `tools: ["Read","Grep","Glob"]`, `canUseTool` denies any path outside `sim/knowledge-base`, in-process MCP server `sim` (`http_request` limited to localhost:4000–4004, `sql_query` in a READ ONLY transaction), `settingSources: []` (isolated from the dev's own Claude settings), adaptive thinking with summarized display, `maxTurns` 25, 3-minute abort.
- Env knobs: `AGENT_MODEL` (default `claude-opus-5-5`), `AGENT_EFFORT` (default `medium`), `AGENT_MAX_TURNS`, `AGENT_TIMEOUT_MS`, `AGENT_ONLY_AUTHORS` (debug: only react to these authors).
- The Genie gate's code location became `sim/genie/index.ts` (exports `genieGate`), a top-level folder for interview work. Spec updated.
- Verified 2026-12-06:
  - A B01-style question was answered correctly: logs trace → DB registration → KB grep → "missing `events:location`". 9 tool calls, no secrets in the reply, about $1.32 estimated.
  - A seam-test gate (`beforeRun` reply) took effect with no restart.
  - Approve mode, including editing the draft, posted the edited text.
- On failure the agent posts "couldn't get to the bottom of this… flagged for the developer", so a scenario never hangs.
