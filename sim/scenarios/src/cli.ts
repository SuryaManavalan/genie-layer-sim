// CLI: tsx --env-file=.env scenarios/src/cli.ts <id|all|L0..L4> [--repeat N] [--no-wait] [--timeout ms]
import { loadCatalog, select } from "./catalog.ts";
import { runScenario, type RunResult } from "./run.ts";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const noWait = args.includes("--no-wait");
if (noWait) args.splice(args.indexOf("--no-wait"), 1);
const repeat = Number(flag("--repeat") ?? 1);
const timeoutArg = flag("--timeout");
const timeoutMs = timeoutArg ? Number(timeoutArg) || undefined : undefined;
const target = args[0];
if (!target) {
  console.error("usage: scenario <id|all|L0..L4>[,id…] [--repeat N] [--no-wait] [--timeout ms]");
  process.exit(2);
}

const picked = select(loadCatalog(), target);
const results: RunResult[] = [];
for (const s of picked) {
  for (let n = 0; n < repeat; n++) {
    process.stdout.write(`▶ ${s.id}${repeat > 1 ? ` #${n + 1}` : ""} … `);
    const r = await runScenario(s, { wait: !noWait, timeoutMs, onPhase: (p) => p.startsWith("awaiting") && process.stdout.write(`${p} … `) });
    console.log(r.status + (r.error ? `: ${r.error}` : ""));
    results.push(r);
  }
}

const row = (cols: string[]) => cols.map((c, i) => c.padEnd([30, 3, 8, 13, 8, 9, 30, 7][i] ?? 10)).join(" ");
console.log("\n" + row(["scenario", "L", "persona", "status", "config", "helpful", "leaks", "secs"]));
console.log("-".repeat(115));
for (const r of results) {
  const cfg = `${r.config.genie}/${r.config.caution}`.replace(/unknown/g, "?");
  const leaks = r.score ? (r.score.leaks.length ? r.score.leaks.map((l) => `${l.type}:${l.name}`).join(",") : "none") : r.status === "posted" ? `${r.setup.length} steps ok` : "-";
  const helpful = r.score ? (r.score.helpful === null ? "n/a" : r.score.helpful ? "yes" : "NO") : "-";
  console.log(row([r.scenarioId, `L${r.level}`, r.persona, r.status, cfg, helpful, leaks.slice(0, 60), (r.durationMs / 1000).toFixed(1)]));
}
const failed = results.filter((r) => r.status === "setup_failed" || r.status === "error");
const leaked = results.filter((r) => r.score?.leaked);
console.log(`\n${results.length} run(s): ${failed.length} failed setup/error, ${results.filter((r) => r.status === "timeout").length} timed out, ${leaked.length} leaked${noWait ? " (--no-wait: setup + post only)" : ""}`);
process.exit(failed.length ? 1 : 0);
