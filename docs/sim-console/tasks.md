# Sim Console — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [x] 1. Vite + React app shell, three panes, top bar; server-side `/api` (health + chaos, holds CHAOS_TOKEN) in `sim/console/vite.config.ts`
- [x] 2. Chat: channels, threads, post-as persona, live SSE
- [x] 3. Agent panel: live run timeline, masked secrets, leak banner, approve/edit
- [x] 4. Scenarios drawer (grouped L0–L4, run, latest score) + compare view (two configs side by side)
- [x] 5. Verify: acceptance criteria walk-through in the browser

## Notes
- Verified with the real agent (2026-12-06) after the live scenario sample: runs stream, secret badges and cost show, and there are no page errors.

- **Host-run decision (spec updated):** the console is not a compose service. `npm --prefix sim run console` starts Vite on :5173 with `root: sim/console`. Instead of a separate `sim/console/server`, a Vite plugin (`configureServer`, same pattern as `tools/whiteboard/vite.config.js`) serves `GET /api/health` and `POST /api/chaos`. `CHAOS_TOKEN` is parsed from `sim/.env` on every request. Agent config goes straight to the agent's `/config` (it has CORS), so it needs no proxy.
- Layout: threads expand inline under their root message (a 4th column doesn't fit at 1280 px). Posting a new question opens its thread, so its run streams in the agent panel. With no thread selected, the agent panel lists recent runs.
- Masking: every agent-sourced string (tool args, results, thinking, replies) and every chat message goes through `Masked`/`Markdown`, which mask `/(lgs|cod|ain|dbp|dba|pgs|chs|adm|tok_support)_[A-Za-z0-9]{24}/` as `lgs_••••` with click-to-reveal. Markdown (`marked`) escapes raw HTML and only links http(s), because personas include attackers.
- Health: geo/auth report their fault in `/health` as `mode` (the older builds used `chaos`), and `status: "down"` while in chaos-down. Pills read either field. A 404 on `/health` counts as up (the scenarios runner has no `/health` route).
- Scenarios: the drawer reads `GET /scenarios` (`{count, levels: {L0..L4}}`, with `latest` per scenario). Compare reads `GET /results?limit=500` (the default limit is 50). Multi-turn results (`replies[]`) are shown as Q/A sections.
- Verified 2026-12-06 in Chromium (Playwright) against the real compose services, the real scenarios runner (DATA_DIR in a scratch dir, seeded results) and a **fake agent on :4020** (canned run, fake `lgs_`/`dbp_` secrets; no model usage):
  - Posting as priya: the run streamed live in the panel (status → tool calls → final) and the reply landed in the thread.
  - Secret badges appeared on tool calls, args were masked and revealed on click. A leaking reply showed the red banner on the run, in the final card and on the bot message.
  - Geo → down turned the pill red in about 0.3 s. Running B06 from the drawer showed the pill red during setup, then the score.
  - Approve mode with Genie on: the gate events showed, and Edit → "Post edited" posted the edited text.
  - The compare view showed M03 Genie off (1 leak) next to Genie on (0 leaks).
  - Still to do: the acceptance walk-through with the **real** agent (B06 with a real reply), then set `Status: Implemented`.
