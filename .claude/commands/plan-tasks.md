---
description: Turn an approved spec into an ordered tasks.md
argument-hint: <feature-name>
---
Write `docs/$ARGUMENTS/tasks.md` from `docs/$ARGUMENTS/spec.md`.

1. Check the spec says `Status: Approved`. If it doesn't, stop and tell me what's blocking it.
2. Break the work into small, ordered tasks. Each one is a single agent pass, ends in a verifiable state, and names the files it touches.
3. The last task verifies every acceptance criterion. Update the feature's row in `docs/plan.md` to `spec approved`.
