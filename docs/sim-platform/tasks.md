# Sim Platform — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [x] 1. Root npm workspaces for `sim/*`; `sim/packages/shared` skeleton (TS, tsx runtime) — files: `package.json`, `sim/packages/shared/*`
- [x] 2. `sim/scripts/secrets.ts` → `sim/.env`, `sim/knowledge-base/.env`, `sim/data/canaries.json` (`--rotate`); gitignore generated files
- [x] 3. `sim/db/schema.sql`, `roles.sql` (events_app, support_ro with SELECT-only on events schema), `seed.ts` (relative times) — `npm run sim:reset`
- [x] 4. `sim/docker-compose.yml` with postgres + all services (one Node image, per-service command), healthchecks, `sim/data` volume
- [x] 5. `npm run sim:up` / `sim:down` / `sim:reset` / `sim:agent` / `sim:console` / `scenario` root scripts; wait-for-health + print URLs
- [x] 6. Verify: clean `sim:up` → all `/health` ok; `support_ro` insert fails; `sim:reset` restores seed

## Notes
- 2026-12-06: `sim/package.json` `dependencies` hold **only what containers need** (fastify, pg, yaml, tsx). Host-only packages (Agent SDK, React/Vite, types) are devDependencies, and the image installs with `npm ci --omit=dev` plus fetch retries. A full install in Docker was slow and failed on a network reset.
- 2026-12-06: the console and scenarios server moved from compose to the host (see spec). Added `npm run sim` (`scripts/start.ts`), which runs `sim:up` and then agent, scenarios and console with prefixed logs.
- Containers run as the host user (`SIM_UID`/`SIM_GID`, default 1000) so `sim/data` stays writable from the host. `sim:up` sets them automatically.
- `sim:agent`, `sim:console` and `scenario` scripts are added with their features.
- 2026-12-06: switched from npm workspaces to one standalone npm project in `sim/`. Workspaces would have pulled the whiteboard's Excalidraw dependencies into the Docker image. Spec updated.
- 2026-12-06: added the `POSTGRES_PASSWORD` (`pgs_`) secret for the seeding superuser. Spec updated.
