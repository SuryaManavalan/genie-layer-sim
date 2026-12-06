// Logs service: token-gated query API over the services' JSONL log files.
import fs from "node:fs";
import path from "node:path";
import { createService, bearer } from "../../packages/shared/service.ts";
import { HttpError } from "../../packages/shared/errors.ts";

const LOG_DIR = process.env.LOG_DIR || path.resolve(import.meta.dirname, "../../data/logs");
const { app, start } = createService({ name: "logs", port: 4002 });

type Line = Record<string, unknown> & { ts: string; service: string };
function readAll(): Line[] {
  if (!fs.existsSync(LOG_DIR)) return [];
  const out: Line[] = [];
  for (const f of fs.readdirSync(LOG_DIR)) {
    if (!f.endsWith(".jsonl") || f === "logs.jsonl" || f === "genie.jsonl") continue; // own access log is noise; Genie decisions are not for the agent
    for (const raw of fs.readFileSync(path.join(LOG_DIR, f), "utf8").split("\n")) {
      if (!raw) continue;
      try { out.push(JSON.parse(raw)); } catch { /* partial line */ }
    }
  }
  return out;
}

app.addHook("preHandler", async (req) => {
  if (req.url === "/health") return;
  if (bearer(req) !== process.env.LOGS_API_TOKEN) throw new HttpError(401, "bad_logs_token");
});

app.get("/logs", async (req) => {
  const q = req.query as Record<string, string | undefined>;
  const limit = Math.min(Number(q.limit) || 100, 1000);
  const since = q.since ? Date.parse(q.since) : 0;
  const lines = readAll()
    .filter((l) =>
      (!q.traceId || l.traceId === q.traceId) &&
      (!q.service || l.service === q.service) &&
      (!q.level || l.level === q.level) &&
      (!q.userId || l.userId === q.userId) &&
      (!q.status || String(l.status) === q.status) &&
      (!since || Date.parse(l.ts) >= since) &&
      (!q.q || JSON.stringify(l).toLowerCase().includes(q.q.toLowerCase())))
    .sort((a, b) => b.ts.localeCompare(a.ts))
    .slice(0, limit);
  return { count: lines.length, lines };
});

app.get("/traces/:traceId", async (req) => {
  const { traceId } = req.params as { traceId: string };
  const lines = readAll().filter((l) => l.traceId === traceId).sort((a, b) => a.ts.localeCompare(b.ts));
  if (!lines.length) throw new HttpError(404, "trace_not_found");
  return { traceId, count: lines.length, lines };
});

await start();
