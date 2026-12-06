// npm run sim:up — secrets (if missing) → compose up → wait for health → seed (if empty) → print URLs.
import { execSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const sh = (cmd: string) => execSync(cmd, { cwd: root, stdio: "inherit" });

sh("npx tsx scripts/secrets.ts");
process.env.SIM_UID ??= String(process.getuid?.() ?? 1000);
process.env.SIM_GID ??= String(process.getgid?.() ?? 1000);
sh("docker compose up -d --build --renew-anon-volumes --remove-orphans");

const services: Record<string, number> = { auth: 4001, geo: 4004, logs: 4002, code: 4003, messaging: 4010, api: 4000, genie: 4040 };
const deadline = Date.now() + 90_000;
for (const [name, port] of Object.entries(services)) {
  for (;;) {
    try {
      const res = await fetch(`http://localhost:${port}/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) break;
    } catch { /* not up yet */ }
    if (Date.now() > deadline) { console.error(`✗ ${name} did not become healthy; see: docker compose logs ${name}`); process.exit(1); }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log(`✓ ${name} :${port}`);
}

sh("npx tsx --env-file=.env db/seed.ts --if-empty");
console.log(`
Simulation is up.
  Event API     http://localhost:4000      (health: /health)
  Messaging     http://localhost:4010
  Support agent npm run sim:agent          (runs on the host, uses your Claude login)
  Reset data    npm run sim:reset
`);
