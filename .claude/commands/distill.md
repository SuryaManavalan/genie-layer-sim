---
description: Distill a feature's whiteboard(s) into its spec.md
argument-hint: <feature-name>
---
Distill the whiteboard(s) for feature `$ARGUMENTS` into `docs/$ARGUMENTS/spec.md`.

1. Run `npm run board:read` on every board in `docs/$ARGUMENTS/`, and view their `.png` snapshots.
2. Follow the mapping in `docs/WHITEBOARDS.md` ("Distilling a board"). Fill every section of `spec.md`: topology table and flow, concrete interfaces and data shapes, testable acceptance criteria, and edge cases.
3. Anything you infer that isn't on the board goes under **Open questions**. Keep `Status: Draft`.
4. Finish with a short list of the decisions I need to make before I approve. Write no code.
