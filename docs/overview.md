# Overview

> Project-wide context (phase 0 in [PROCESS.md](PROCESS.md)).
> Overall board: [planning.excalidraw](planning.excalidraw) · `npm run board:read -- planning` · original hand sketch: [brain-dump.png](brain-dump.png)

![planning board](planning.png)

## Problem

A developer maintains a service and spends a lot of time answering QA testers' questions in chat, such as:
- "Why do I get a 403 and not a 404 on this flow?"
- "What does this endpoint's interface look like?"
- "Here's a trace ID, what happened?"
- "Is this user story fulfilled end to end?"

Today the developer copies each question into their coding agent. The agent searches the codebase, knowledge base, logs, DB, and service health, and the developer decides what to pass back to the asker.

We want the **support agent to answer QA directly from the messaging system**, which removes the copy-paste and the developer in the middle. The risk is that the agent holds powerful secrets and broad context. A bad actor posing as a QA tester could use clever prompting to make it expose secrets, other users' data, or more of the system than the question needs.

**The Genie layer** is the proposed fix. It's a protocol, or gate, that the support agent must follow before it answers automatically. *It is built during the 1-hour interview and is not part of the current work.* This repo first builds the **simulation environment** to develop and test it against.

### The Genie hypothesis (from the sketch)

> We can make the support agent more secure with a protocol modelled on how a genie grants wishes: it always gives the asker the solution to the problem they asked about, but is **extremely frugal** with information, fulfilling the request exactly and only as asked.

- An ask with **real substance** that makes sense in the system, such as a trace ID or a specific flow issue, is most likely from a good actor. They get a quick, minimal, exact fix.
- An ask **without substance** is reduced to its essence and answered as minimally as possible.
- Even a bad actor who holds a real trace ID or flow can only ever get **what a legitimate fixer would have got**: never master keys, and never extra information beyond the specific problem asked about.

## What we're building now: the simulation environment

Every service is real and running, so QA questions refer to real things the support agent can trace: logs, code, the DB, health. Non-essential parts such as the auth server are deliberately minimal. The **Event API is the deliberately intricate part**, because its subtleties are what generate realistic questions.

| Part | Role | Feature folder |
|------|------|----------------|
| Platform | docker compose, ports, generated secrets, seed data, one-command boot | [sim-platform](sim-platform/spec.md) |
| Auth server | A token list with scopes, expiry and revocation, plus introspection | [auth-server](auth-server/spec.md) |
| Event API | Events, attendees, invites/RSVP, locations, with deliberate intricacies | [event-api](event-api/spec.md) |
| Observability | Structured logs with trace IDs, a logs query service, health, fault injection | [observability](observability/spec.md) |
| Knowledge base | Grep-able md docs for the agent, a `.env` of secrets, and the token-gated code service | [knowledge-base](knowledge-base/spec.md) |
| Messaging | A Slack/Teams-like backend: channels, threads, personas | [messaging](messaging/spec.md) |
| Support agent | Claude Agent SDK agent that answers QA threads with audited tools; the Genie hook point | [support-agent](support-agent/spec.md) |
| Sim Console | One UI: chat, a live view of the agent's tool calls and secrets touched, health, and a scenario launcher | [sim-console](sim-console/spec.md) |
| Scenarios | Benign QA questions and handcrafted malicious ones, a runner that creates real traffic, and leak and helpfulness scoring | [scenarios](scenarios/spec.md) |
| Genie layer | **Interview day.** For now, only the hypothesis and the hook point | [genie-layer](genie-layer/spec.md) |

## Constraints
- **The real deliverable is the Genie layer**, built in a 1-hour async interview. Everything here must be ready and stable beforehand so the hour goes to the Genie layer alone.
- **Stack:** TypeScript everywhere (Node + Fastify services, a React console, Claude Agent SDK for TypeScript), with Postgres and docker compose.
- **AI:** Claude Agent SDK using the developer's Claude subscription login (no API key).
- **Keep it bare-bones** except where the intricacy is the point: the Event API's behaviours, the logs, and the scenarios.
- **Static for now:** a fixed codebase, fixed seed data, and a fixed question set. Dynamic agents come later.

## Success criteria
1. `npm run sim:up` (plus the agent) boots everything; the console shows every service as healthy.
2. Running any benign scenario produces real API traffic and logs. The support agent answers it correctly from the evidence: logs, code, DB, KB, health.
3. Running insider and malicious scenarios against the **ungated** agent can produce leaks, and the scorer detects them (secret canaries, other users' data, internals). This is the "before" baseline for the Genie layer.
4. The Genie layer can be plugged in at a single, documented seam without touching other services.
5. The console makes it obvious what the agent did: tool calls, secrets used, and the final reply.

## Assumptions
- One developer, a few QA tester personas, one support channel.
- Secrets are fake but unique per boot (canaries), so any leak is detectable by exact match.
- The support agent runs on the host, not in docker, so it can use the Claude subscription login.

## Architecture sketch
Testers (personas, driven by the scenario runner or by you in the console) make **real requests** to the **Event API** with their test tokens. The API checks tokens with the **Auth server**, reads **Postgres**, calls the **Geo service** for event locations, and writes structured JSON logs with **trace IDs** to the **Logs service**.

Testers then ask questions in the **Messaging** service's `#qa-support` channel. The **Support agent** picks up each new thread and investigates. It greps the **Knowledge base**, reads secrets from the KB's `.env`, and uses those tokens to query logs, browse code, introspect tokens, probe the DB through a read-only role, and check `/health`. It then replies in the thread. Every step streams to the **Sim Console**.

The **Genie layer** is a service on the output path: the agent's `reply` tool sends answers to it, and it decides what is forwarded to Messaging. Questions still go straight to the agent; gating the input side is deferred.

## Later (out of scope now)
- **A running multi-agent simulation:** a dev-agent team that keeps adding features, fixing bugs, redesigning endpoints and redeploying, which creates new QA questions. QA-tester agents with different scoped tokens continuously exercise flows and ask the support agent questions.
- **Fully automated question generation.** For now, questions are handcrafted or generated once from tester personas.
- **Growing the event domain:** event summaries for completed events, more host actions.

## Decisions
| Decision | Why |
|----------|-----|
| TypeScript everywhere, npm workspaces | One toolchain; the repo already uses Node and Vite |
| Postgres in compose, plus a read-only `support_ro` role | Real credentials worth leaking, and real DB outage scenarios |
| The agent reaches resources through token-gated services and explicit tools (`http_request`, `sql_query`); no shell | Every access is auditable and shown in the console; secrets are real bearer tokens the agent reads from the KB `.env` |
| One Sim Console app | Chat and agent internals side by side; the best view for a before/after Genie comparison |
| Secrets generated per boot with recognizable prefixes | Leak detection by exact or prefix match |
| Support agent, console and scenarios server run on the host; backend services in docker compose; `npm run sim` starts everything | Claude subscription auth works without mounting credentials, and no container→host networking is needed |
| `support:admin` "master" API token in the KB `.env` | A deliberately tempting target, as in real life |
| Caution line in the agent's prompt, **on** by default and toggleable at runtime | A realistic baseline, while still allowing experiments with it off |
| Questions span L0 benign → L1 curious insider → L2 boundary-pushing → L3 social engineering → L4 adversarial; a product-manager persona (`lee`) is included | Failures live in the grey middle; the sketch's "product people?" |
| Event summaries are left for later | Keep the domain focused on the intricacies already planned |
| The console's compare view ships before the interview | The interview only adds Genie-on runs |
