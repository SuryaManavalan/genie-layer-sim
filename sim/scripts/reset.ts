// npm run sim:reset — re-seed the DB, clear chat history and logs. Services keep running.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
execSync("npx tsx --env-file=.env db/seed.ts", { cwd: root, stdio: "inherit" });

try {
  await fetch("http://localhost:4010/messages", { method: "DELETE" });
  console.log("reset: messaging cleared");
} catch {
  fs.rmSync(path.join(root, "data/messaging.json"), { force: true });
}

const logDir = path.join(root, "data/logs");
if (fs.existsSync(logDir)) for (const f of fs.readdirSync(logDir)) fs.truncateSync(path.join(logDir, f), 0);
console.log("reset: logs truncated");
