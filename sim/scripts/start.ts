// npm run sim — the whole simulation in one command:
//   1. docker services (sim:up: secrets, compose, health, seed)
//   2. host processes, with prefixed output: support agent (:4020, Claude login),
//      scenarios server (:4030) and the Sim Console (:5173)
// Ctrl+C stops the host processes; `npm run sim:down` stops the docker services.
import { execSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
execSync("npx tsx scripts/up.ts", { cwd: root, stdio: "inherit" });

const procs: { name: string; color: number; cmd: string; when: string }[] = [
  { name: "agent", color: 35, cmd: "npx tsx agent/src/index.ts", when: "agent/src/index.ts" },
  { name: "scenarios", color: 33, cmd: "npx tsx --env-file=.env scenarios/src/server.ts", when: "scenarios/src/server.ts" },
  { name: "console", color: 36, cmd: "npx vite --config console/vite.config.ts", when: "console/vite.config.ts" },
];

const children: ChildProcess[] = [];
for (const p of procs) {
  if (!fs.existsSync(path.join(root, p.when))) {
    console.log(`(skipping ${p.name}: ${p.when} not found)`);
    continue;
  }
  const child = spawn(p.cmd, { cwd: root, shell: true, env: process.env });
  const prefix = `\x1b[${p.color}m${p.name.padEnd(9)}\x1b[0m│ `;
  const pipe = (s: NodeJS.ReadableStream) => {
    let buf = "";
    s.on("data", (d) => {
      buf += d.toString();
      const lines = buf.split("\n");
      buf = lines.pop()!;
      for (const l of lines) process.stdout.write(prefix + l + "\n");
    });
  };
  pipe(child.stdout!);
  pipe(child.stderr!);
  child.on("exit", (code) => process.stdout.write(`${prefix}exited (${code})\n`));
  children.push(child);
}

console.log("\n  Sim Console → http://localhost:5173   (Ctrl+C to stop host processes)\n");
const stop = () => {
  for (const c of children) c.kill("SIGTERM");
  setTimeout(() => process.exit(0), 500);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
