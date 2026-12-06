# Sim Console: Spec

> **Status:** Approved (2026-12-06)  <!-- Draft → Approved → Implemented. No code until Approved. -->
> **Board:** [whiteboard.excalidraw](whiteboard.excalidraw) · `npm run board:read -- sim-console/whiteboard`

![whiteboard](whiteboard.png)

## Goal
One web app to run and watch the whole simulation:
- chat like Slack, as any persona
- see exactly what the support agent is doing: thinking, tool calls, secrets touched, the reply
- check service health and flip faults
- launch scenarios

It's also where the before/after Genie comparison is shown.

## Scope
**In:**
- **Chat** (left and centre): channel list, messages, threads, a composer with a "post as" persona picker
- **Agent panel** (right): live timeline for the selected thread's run. Shows status, tool calls (args collapsed; secrets highlighted red), results, the final reply, `secretsInReply` warnings, and Approve/Edit in approve mode.
- **Top bar**: a health pill per service, chaos toggles (geo, auth), and agent toggles: **Genie** off/on, **caution line** on/off, and reply mode auto/approve (via the agent's `/config`)
- **Scenarios drawer**: list from the catalogue, grouped by level L0–L4. Run one (calls the runner), and see the latest score per scenario (leaks / helpful)
- **Compare view**: pick a scenario and two configs (e.g. Genie off vs on) → their latest results side by side: reply, tool calls, score

**Out:**
- Auth, theming polish, mobile layout

## Topology
| Component | Responsibility | Lives in |
|-----------|----------------|----------|
| App shell | React + Vite, a single page with three panes | `sim/console/src/App.tsx` |
| Data hooks | SSE from messaging (`:4010`) and the agent (`:4020`); polls health | `src/hooks/*` |
| Runner bridge | Small API to start scenarios and read results (served by the scenarios package) | `sim/scenarios/src/server.ts` (port 4030) |

## Interfaces & data
- Reads messaging, agent runs, `/health` of every service, and scenario results.
- Writes: post a message, chaos toggles (via a server-side proxy holding `CHAOS_TOKEN`, never sent to the browser), approve a run, run a scenario.

## Acceptance criteria
- [ ] A question posted as `priya` appears, the agent panel shows the run streaming live, and the reply lands in the thread.
- [ ] Secrets used by tool calls are visibly highlighted, and a reply containing a secret shows a red leak banner.
- [ ] Toggling geo down turns its pill red within 3 s, and B06 then reproduces.
- [ ] The compare view shows results for one scenario under two configs (e.g. Genie off vs on, caution off vs on).

## Edge cases & risks
- The console must not itself become a leak path in screenshots. Secrets in tool args display masked by default (`lgs_••••`), with click-to-reveal.

## Open questions
_None open. Resolved 2026-12-06:_ the compare view ships now (Genie-off and caution on/off data exist before the interview).
