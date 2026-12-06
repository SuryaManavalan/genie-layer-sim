# Process: whiteboard → spec → code

This repo uses lightweight **spec-driven development**. Nobody writes code, human or agent, until the thing being built is drawn, specified, and approved. The twist is that the first planning step is **visual**. Each feature starts on an Excalidraw whiteboard that the human and an agent sketch on together. The board is then distilled into a markdown spec that agents implement against.

```
docs/
├── PROCESS.md            ← this file
├── WHITEBOARDS.md        ← how agents read and draw on boards
├── overview.md           ← the problem, constraints, success criteria (project-wide)
├── plan.md               ← feature breakdown, order, status (project-wide)
├── planning.excalidraw   ← big-picture board: system sketch, feature map
├── planning.png          ← auto-generated snapshot of the board
└── <feature>/            ← one folder per feature (npm run feature:new -- <feature>)
    ├── whiteboard.excalidraw  (+ .png snapshot; add more boards freely)
    ├── spec.md           ← what + topology + acceptance criteria
    └── tasks.md          ← ordered implementation plan
```

## The loop

| # | Phase | Artifact | Who | Exit gate |
|---|-------|----------|-----|-----------|
| 0 | **Frame** | `overview.md`, `planning.excalidraw`, `plan.md` | human + agent | Features listed in `plan.md` in build order |
| 1 | **Sketch** | `<feature>/whiteboard.excalidraw` | human draws, agent reads and adds | The shape of the solution is visible on the board |
| 2 | **Distill** | `<feature>/spec.md` | agent drafts from the board, human edits | Human sets `Status: Approved` |
| 3 | **Plan** | `<feature>/tasks.md` | agent | Small, ordered, verifiable tasks |
| 4 | **Build** | code + tests | agent, task by task | Each task checked off |
| 5 | **Verify** | acceptance criteria in `spec.md` | agent runs, human confirms | `Status: Implemented`, `plan.md` updated |

Small features can collapse phases. A one-box board, or no board at all, is fine when the idea is already clear. Phase 2 (an approved spec) is the one gate that is never skipped.

## Rules

1. **No code without an approved spec.** If `spec.md` doesn't say `Status: Approved`, the next step is the board or the spec, not code.
2. **The spec is the source of truth, and the board is how we got there.** When implementation reveals the spec is wrong, update the spec first (note it in `tasks.md`), then the code.
3. **Boards are shared.** The human sketches by hand; the agent reads boards with `npm run board:read` and draws through the `pending` queue (see [WHITEBOARDS.md](WHITEBOARDS.md)). Either can propose; the human decides.
4. **Distilling is translation, not invention.** Frames become components, arrows become flows and interfaces, and notes become requirements or open questions. Anything the agent adds beyond the board goes under *Open questions* for the human to confirm.
5. **Small, verifiable steps.** Each task in `tasks.md` ends in a state you can check: a test passes, a command runs, a screen renders.

## Quick start

```bash
npm install
npm run boards                     # whiteboard server → http://localhost:5199
npm run feature:new -- my-feature  # docs/my-feature/{spec.md,tasks.md,whiteboard.excalidraw}
npm run board:new -- my-feature/data-model   # extra board in a feature
npm run board:list                 # all boards + their URLs
npm run board:read -- my-feature/whiteboard  # text outline of a board (what agents read)
```

Open a board URL in **VS Code's integrated browser** (Command Palette → *Simple Browser: Show*, or the built-in Browser) and keep it beside the agent chat. Your strokes autosave to the `.excalidraw` file, and the agent's changes appear on the canvas live.
