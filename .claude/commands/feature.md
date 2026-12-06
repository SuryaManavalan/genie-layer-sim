---
description: Start a new feature folder (board + spec + tasks) and add it to the plan
argument-hint: <feature-name> [short description]
---
Start a new feature: $ARGUMENTS

1. Pick a kebab-case name from the first argument and run `npm run feature:new -- <name>`.
2. Add a row to `docs/plan.md` with status `sketching`.
3. Fill in only the **Goal** in `docs/<name>/spec.md`, using the description if one was given. Leave the rest for after sketching.
4. Give me the board URL it printed and suggest 2–3 things worth sketching first. Write no code.
