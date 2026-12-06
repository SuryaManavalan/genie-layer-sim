# genie-layer-sim

Built with a **whiteboard → spec → code** process: every feature is sketched on an Excalidraw board with an AI agent, distilled into a markdown spec, approved, and only then implemented.

- **Process:** [docs/PROCESS.md](docs/PROCESS.md)
- **Project overview and plan:** [docs/overview.md](docs/overview.md) · [docs/plan.md](docs/plan.md)
- **Agent instructions:** [AGENTS.md](AGENTS.md) (Claude Code reads it via [CLAUDE.md](CLAUDE.md))

## Run the simulation

```bash
npm install          # also installs sim/
npm run sim          # docker services + support agent + scenarios server + console
open http://localhost:5173
```

Needs Docker and a logged-in Claude Code (`claude`), which the support agent uses through the Claude Agent SDK. `npm run sim:reset` restores the seed data. The Genie layer is the service in [`sim/genie/server.ts`](sim/genie/server.ts). Build its logic in `review()`.

## Whiteboards

```bash
npm install
npm run boards        # http://localhost:5199, open it in VS Code's integrated browser
```

Boards are plain `.excalidraw` files under `docs/`, so they're diffable, reviewable, and readable by agents.

- What you draw autosaves to the file, along with a `.png` snapshot that the specs embed.
- Agents read a board as a text outline (`npm run board:read -- <board>`).
- Agents draw by queueing shapes in the file. The open editor applies them live.

See [docs/WHITEBOARDS.md](docs/WHITEBOARDS.md).
