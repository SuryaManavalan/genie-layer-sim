---
description: Implement the next unchecked task(s) of a feature
argument-hint: <feature-name> [task number | "all"]
---
Implement feature `$ARGUMENTS` from its docs.

1. Read `docs/<feature>/spec.md` (it must be `Status: Approved`) and `docs/<feature>/tasks.md`.
2. Do the next unchecked task (or the one or ones I named). Verify it actually works: run it or test it. Check it off and add notes for any decision or deviation. If the spec was wrong, fix the spec too.
3. Set `docs/plan.md` to `building`. When every task is done and the acceptance criteria pass, set `spec.md` to `Status: Implemented` and `plan.md` to `done`.
4. Report what changed and how you verified it.
