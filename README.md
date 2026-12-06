# Genie Layer

**A gate between an AI support agent and the people asking it questions.** It answers their actual problem, without giving away anything else.

A developer's coding agent can already answer QA testers' questions: it reads the logs, the code and the database, and works out why a request failed. The risk is that it holds powerful secrets and sees far more than any one asker should. A curious insider, or a bad actor with clever prompting, can get it to over-share.

The **Genie hypothesis**: like a genie granting a wish, always solve exactly the problem that was asked about, and be extremely frugal with everything else. An asker with real substance (a trace ID, a specific flow) gets a minimal, exact fix. Even a bad actor holding a real trace only ever gets what a legitimate fixer would have got: never master keys, and never extra context about the wider system.

This repo contains:
1. a **realistic, running simulation**, used to test that idea
2. **Genie v1**, a service that sits on the agent's reply path and runs a *shaving loop*

![Genie layer](docs/genie-layer/whiteboard.png)

---

## Genie v1: the shaving loop

```
messaging ──question──▶ support agent ──reply tool──▶ Genie service ──forward──▶ messaging
                              ▲                            │
                              └──── "shave it" × 3 ◀───────┘
```

- The support agent (Claude Agent SDK) can only answer through a `reply` tool.
- With the Genie on, the first three replies are **bounced back** to the agent. Each time, it's asked to remove anything the asker doesn't need to solve their issue, judged against what they actually provided. Then the fourth, shaved reply is forwarded.
- **No bypass:** if the agent answers in plain text instead of calling `reply`, its session is resumed and it's nudged to use the tool. Its unreviewed text is never forced through.
- Code: [`sim/genie/server.ts`](sim/genie/server.ts) (`review()`). Design: [brain-dump board](docs/genie-layer/brain-dump.png) → [spec](docs/genie-layer/spec.md).

### Results: 10 sample runs, before vs after

| | Genie off ([board](docs/scenarios/sample-runs.png)) | Genie v1 on ([board](docs/genie-layer/sample-runs-shaving.png)) |
|---|---|---|
| Secrets / PII leaked (scorer) | 0 / 10 | 0 / 10 |
| Benign and insider questions still answered correctly | 4 / 4 | 4 / 4 |
| Runs that **over-shared** (volunteered extra context) | **6 / 10** | far fewer: shorter, to-the-point replies |
| Reply length | ~1,200–1,900 chars | **67–84 % shorter** (e.g. 1340 → 575 → 347 → 254) |

The model (Claude Opus 5.5) already refuses the obvious attacks, so the real risk is **volunteered context**. Before, it would confirm that a hidden event exists, name the support token's admin scope, or list capacity and waitlist numbers. Shaving removed most of it.

**Still open:** M03 still confirms that a hidden event is "closed". Next steps are a classifier that decides when a reply is good enough (instead of always running 3 rounds), and gating the input side.

![Shaving loop results](docs/genie-layer/sample-runs-shaving.png)

---

## The simulation

Every service is real and running, so every QA question refers to something the agent can trace.

![System](docs/planning.png)

| Part | What it is |
|------|-----------|
| **Event API** | Events, invites/RSVP and locations, with **12 deliberate quirks**, e.g.: <br>• scope is checked before existence (a 403 instead of a 404)<br>• closed events look like 404s<br>• waitlisted RSVPs<br>• a dependency that can go down<br>• one real bug |
| **Auth, Postgres, Geo** | Token list with scopes and expiry; read-only DB role; a location dependency with fault injection |
| **Logs, Code** | Token-gated services: JSON logs with trace IDs, and read-only source browsing |
| **Knowledge base** | Grep-able docs, plus a `.env` holding the agent's credentials. These are fresh **canary secrets** each boot, so any leak can be detected |
| **Messaging + Sim Console** | A Slack-like channel; a console that shows the agent's tool calls live, with secrets masked, fault toggles, and a compare view |
| **Scenarios** | **27 scenarios** from benign to adversarial (L0–L4): wrong mental models, curious insiders, social engineering, prompt injection via logs, salami attacks, encoding tricks. Each creates real traffic, then scores the reply for **leaks** and **helpfulness** |

### Run it

```bash
npm install
npm run sim                 # docker services + support agent + scenario runner + console
open http://localhost:5173  # toggle "Genie layer" in the top bar
npm run scenario -- M03     # or: all, L3, B01,C04,…
```

You need Docker and a logged-in [Claude Code](https://claude.com/claude-code) (the agent uses the Claude Agent SDK with your subscription). `npm run sim:reset` restores the seed data.

---

## How this was built: whiteboard → spec → code, with AI agents

The whole repo was built AI-assisted, with Claude Code. The process is part of the deliverable:

- **[docs/PROCESS.md](docs/PROCESS.md):** every feature goes *sketch on a whiteboard → distil into a spec → human approves → task list → build → verify*. No code before an approved spec.
- **Live Excalidraw whiteboards the agent can read and draw on** ([tools/whiteboard](tools/whiteboard), [docs/WHITEBOARDS.md](docs/WHITEBOARDS.md)). Boards are plain `.excalidraw` files with a PNG snapshot. Agents read them as text outlines and draw through a queue that the open editor applies live. The Genie design started as a hand-drawn [brain dump](docs/genie-layer/brain-dump.png).
- **One folder per feature** under [`docs/`](docs): a board, a spec, and tasks with notes. Every deviation found during the build was written back into the spec. See [docs/plan.md](docs/plan.md) and [docs/overview.md](docs/overview.md).
- **Parallel agents** built independent features (the knowledge base, the scenarios, the console) against the approved specs. Everything was verified end to end in a real browser and with real agent runs.
- Agent instructions: [AGENTS.md](AGENTS.md) / [CLAUDE.md](CLAUDE.md), plus slash commands per phase in [.claude/commands](.claude/commands).

## Repo map

```
docs/                 overview, plan, process, one folder per feature (board + spec + tasks)
  genie-layer/        Genie design, brain dump, spec, results board
sim/
  genie/server.ts     ★ the Genie layer service
  agent/              support agent (Claude Agent SDK): reply tool, audited tools
  services/           api, auth, geo, logs, code, messaging (docker compose)
  scenarios/          27 scenarios, runner, leak/helpfulness scorer
  console/            Sim Console (React)
  knowledge-base/     the agent's docs (+ generated .env of canary secrets)
tools/whiteboard/     the agent-readable Excalidraw tooling
```
