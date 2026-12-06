---
description: Read a whiteboard and collaborate on it (add, rearrange, or suggest shapes)
argument-hint: <board, e.g. my-feature/whiteboard> [what to do]
---
Whiteboard collaboration on: $ARGUMENTS

1. Read `docs/WHITEBOARDS.md` if you haven't this session.
2. Run `npm run board:read -- <board>` and view the `.png` snapshot next to the board file.
3. Briefly restate what the board currently says: components, flows, open questions.
4. If I asked for changes, make them through the board file's `"pending"` queue (one focused batch, with your suggestions in yellow). Then re-run `board:read` to confirm they applied. If they're still pending, tell me to open the board URL.
5. If I didn't ask for changes, suggest the gaps you see (missing components, unclear flows, unhandled failure cases) and offer to draw them.
