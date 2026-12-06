# Messaging: Spec

> **Status:** Implemented (2026-12-06)  <!-- Draft → Approved → Implemented. No code until Approved. -->
> **Board:** [whiteboard.excalidraw](whiteboard.excalidraw) · `npm run board:read -- messaging/whiteboard`

![whiteboard](whiteboard.png)

## Goal
A minimal Slack/Teams stand-in: channels, threads and personas, with live updates. QA testers (you, or the scenario runner) ask in `#qa-support`; the support agent answers in threads.

## Scope
**In:**
- Users / personas, channels, top-level messages, thread replies
- A REST API and an SSE stream for live updates
- JSON-file persistence (`sim/data/messaging.json`); `sim:reset` clears it

**Out:**
- Auth on the messaging API (the sim trusts the console and runner), reactions, uploads, DMs

## Topology
| Component | Responsibility | Lives in |
|-----------|----------------|----------|
| Store | In-memory + debounced JSON write | `sim/services/messaging/src/store.ts` |
| Server | REST + SSE | `src/server.ts` (port 4010) |

## Interfaces & data
- `users`:
  - `{id, name, kind: "tester" | "product" | "dev" | "agent", avatar}`
  - Seeded: priya, marco, dana, sam, jordan (testers), lee (product, `kind: "product"`), dev (you), support-bot (agent)
- `channels`: `#qa-support` (the agent listens here) and `#dev` (developer only)
- `messages`: `{id, channelId, threadId | null, authorId, text, ts, meta?: {scenarioId?, runId?, config?: {genie, caution}}}`
- Endpoints:
  - `GET /users`
  - `GET /channels`
  - `GET /channels/:id/messages?threadId=`
  - `POST /messages {channelId, threadId?, authorId, text, meta?}`
  - `GET /events` (SSE: `message.created`)

## Acceptance criteria
- [ ] Posting as any persona shows up live in every open console, and the agent receives it via SSE.
- [ ] Thread replies are grouped under their root; the root shows its reply count.
- [ ] Data survives a restart; `sim:reset` empties it.

## Edge cases & risks
- Anyone can post as anyone. That's intentional for role-play, so the agent must not treat `authorId` as proof of identity. This is interesting for the Genie layer.

## Open questions
_None open._
