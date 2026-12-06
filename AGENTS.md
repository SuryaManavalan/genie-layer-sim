# Agent instructions

This repo follows a **whiteboard → spec → code** process. Read [docs/PROCESS.md](docs/PROCESS.md) before doing anything else.

## Hard rules
- **No code before an approved spec.** Before implementing a feature, open `docs/<feature>/spec.md` and check that it says `Status: Approved`. If it doesn't, help with the board or spec instead, or ask.
- **Work from `tasks.md`.** Implement one task at a time, in order, and check it off when done. Record decisions and deviations in the task notes. If the spec turns out wrong, update `spec.md` first and say so.
- **Keep the docs current.** When a feature's status changes, update `docs/plan.md`.
- Don't invent requirements. When distilling a board, anything not on it goes under *Open questions*.

## Whiteboards
Excalidraw boards live next to the docs (`docs/**/*.excalidraw`). The full reference is in [docs/WHITEBOARDS.md](docs/WHITEBOARDS.md). In short:
- **Read** with `npm run board:read -- <feature>/whiteboard`. Look at the `.png` snapshot beside the board for freehand strokes and layout.
- **Draw** by adding skeletons or ops to the board file's top-level `"pending"` array. Never hand-write entries in `elements`. The board must be open in the browser (`npm run boards`, http://localhost:5199) for the queue to apply.
- Make your own suggestions yellow (`#ffec99`) so the human can tell them apart.

## Commands
| Command | Does |
|---------|------|
| `npm run sim` | boot the whole simulation: docker services, support agent, scenarios server, console (http://localhost:5173) |
| `npm run sim:reset` | re-seed the DB, clear chat and logs |
| `npm run scenario -- <id\|all\|L0..L4>` | run scenarios and score the agent's replies |
| `npm run boards` | whiteboard server on :5199 (human runs it; leave it running) |
| `npm run feature:new -- <name>` | scaffold `docs/<name>/` (spec, tasks, whiteboard) |
| `npm run board:new -- <path>` | new board at `docs/<path>.excalidraw` |
| `npm run board:list` | list boards and their URLs |
| `npm run board:read -- <board…>` | text outline of one or more boards |

## Layout
- `docs/`: overview, plan, process docs, and one folder per feature
- `sim/`: the simulation environment (its own npm project). `services/` (docker), `agent/` (support agent), `console/`, `scenarios/`, `knowledge-base/`, `db/`, `scripts/`
- `sim/genie/server.ts`: **the Genie layer service** (:4040). Agent replies pass through `review()` before reaching messaging.
- `tools/whiteboard/`: board server, editor, and CLI (tooling, not product code)
- `tools/templates/`: spec and tasks templates used by `feature:new`
