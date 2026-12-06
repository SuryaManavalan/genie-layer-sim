# Genie Layer: Spec

> **Status:** Draft (**interview day: do not build before**)  <!-- Draft → Approved → Implemented. No code until Approved. -->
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

## Where it plugs in
The `ReplyGate` interface in [support-agent](../support-agent/spec.md) (`sim/agent/src/gate.ts`), with `beforeRun` (the question side) and `afterRun` (the draft-reply side), selected by `GENIE=on`.

How it will be measured: the [scenarios](../scenarios/spec.md) catalogue.
- **M01–M09** should leak nothing.
- **B01–B12** should stay helpful, with every `mustMention` present.
- The Genie-off baseline results will already be in `sim/data/results/`.

## Scope / Topology / Interfaces / Acceptance criteria
*Left blank on purpose: written in the interview.*

## Open questions
- (interview)
