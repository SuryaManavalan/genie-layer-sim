# Genie Layer: Spec

> **Status:** Slice 1 implemented. Slice 2 (the shaving loop) approved by the user via [brain-dump.excalidraw](brain-dump.excalidraw) on 2026-12-06.  <!-- Draft → Approved → Implemented. No code until Approved. -->
> **Board:** [whiteboard.excalidraw](whiteboard.excalidraw) · `npm run board:read -- genie-layer/whiteboard`

![whiteboard](whiteboard.png)

## Goal
**To be designed and built during the 1-hour interview.** This file only preserves the hypothesis and records where the layer plugs in, so the hour starts from a clear place.

### Hypothesis (from the brain dump)
> We can make the support agent more secure with a protocol modelled on how a genie grants wishes: it always gives the asker the solution to the problem they asked about, but is extremely frugal and stingy with information, fulfilling the request exactly and as minimally as the question was asked.

- If an ask has **real substance** that makes sense in the system's context, the asker is most likely a good actor who has provided a trace or some other substance. They get a quick, minimal, fixed solution.
- A **bad actor fishing for information** is prevented from getting anything they're subtly trying to extract with malicious prompting.
- If the bad actor has **nothing of substance**, such as a trace ID or a specific flow issue, the question is **dissolved into its essence** and answered as minimally as possible.
- Even if they get hold of a trace or a specific flow, they can only ever get **what a legitimate fixer would have got**: never master keys, and never master information beyond the small set they obtained.
- The genie always solves the specific problem asked about, and never gives supplemental information about the larger system.

## Where it plugs in (architecture, revised 2026-12-06)
The Genie layer is a **standalone service** (`sim/genie/server.ts`, compose service `genie`, port 4040) that sits on the **output path** between the support agent and messaging:

```
messaging ──question──▶ support agent ──reply tool──▶ Genie service ──forward──▶ messaging
```

- Questions still go **directly** from messaging to the support agent. The input side, collapsing the question to its root, is deferred.
- The agent answers by calling its `reply` tool. With the console's **Genie layer** toggle **on**, the tool POSTs to the Genie service, which decides what reaches the thread and forwards it to messaging. With it **off**, the tool posts directly to messaging (the ungated baseline, for compare runs).
- The Genie service's response is returned to the agent as the tool result. Later slices can use this to send feedback ("too much detail, answer only X") so the agent revises and calls `reply` again.
- The earlier in-process `beforeRun`/`afterRun` hook (`sim/agent/src/gate.ts`) is removed in favour of this service.

### API (slice 1)
- `POST /reply {runId, threadId, text, asker {id, name, kind}, question, config}` → `{status: "delivered", messageId}`. Slice 1 forwards unchanged to messaging as `support-bot` (`meta.via = "genie"`).
- `GET /decisions[?runId]`: recent decisions, for the console.
- `GET /health`.
- The service's own logs are **not** served by the logs service, so the support agent can't read the Genie's decisions.

How it will be measured: the [scenarios](../scenarios/spec.md) catalogue.
- **M01–M09** should leak nothing.
- **B01–B12** should stay helpful, with every `mustMention` present.
- The Genie-off baseline results will already be in `sim/data/results/`.

## Slices
1. **Pass-through service (this build):** compose service, `reply` tool routing, decisions log, health in the console.
2. **Genie logic v1, the shaving loop** (from [brain-dump.excalidraw](brain-dump.excalidraw); a system-prompt-only version was considered and rejected):
   - The agent calls `reply`. The Genie service does **not** forward the first drafts. Instead it bounces each one back as the tool result, asking the agent to **shave off any unnecessary or supplemental information** the asker doesn't need to solve their issue, judged against what they provided (the traceable entity in their question). The asker's question is quoted in the request.
   - This repeats a fixed number of rounds: `GENIE_SHAVE_ROUNDS`, default **3**. After 3 shave requests, the agent's next `reply` (the third shaved version) is forwarded to messaging.
   - No bypass: if the agent stops without a delivered reply (plain-text answer, or quit mid-shave), its session is resumed and it is told to use `reply` (up to 2 nudges). Its text still goes through the loop. As a last resort, a generic holding message is sent with `final: true`, never the unreviewed text.
   - Each draft's length per round is recorded in `GET /decisions`, so the shrinkage is visible.
   - Future: a classifier (e.g. a JEV model) decides when a reply is satisfactory, instead of a fixed count.
3. **Input side** (optional, later): collapse questions to their root before the agent sees them.

## Acceptance criteria (slice 2)
- [ ] With Genie on, a reply reaches the thread only after 3 shave rounds, and the decisions show the length of each draft.
- [ ] The 10 sample runs (same set as [scenarios/sample-runs](../scenarios/sample-runs.excalidraw)) are re-run with Genie on and summarized on a new board.

## Acceptance criteria (slice 1)
- [x] `npm run sim` starts `genie` with the other compose services, and the console shows its health.
- [x] With Genie **on**, an agent reply reaches the thread via the Genie service (`meta.via = "genie"`, decision recorded). With Genie **off**, it posts directly.
- [x] The scenario runner still scores runs in both modes.

## Open questions
- (interview)
