// Structured JSON logger: one line per event to stdout and to $LOG_DIR/<service>.jsonl.
// The logs service reads those files; the support agent queries them with LOGS_API_TOKEN.
import fs from "node:fs";
import path from "node:path";
import { currentTrace } from "./trace.ts";

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof LEVELS;
const threshold = LEVELS[(process.env.LOG_LEVEL as Level) || "debug"] ?? 10;
const logDir = process.env.LOG_DIR || path.resolve(import.meta.dirname, "../../data/logs");

export function createLogger(service: string) {
  fs.mkdirSync(logDir, { recursive: true });
  const file = fs.createWriteStream(path.join(logDir, `${service}.jsonl`), { flags: "a" });
  const write = (level: Level, fields: Record<string, unknown>) => {
    if (LEVELS[level] < threshold) return;
    const traceId = currentTrace()?.traceId;
    const line = JSON.stringify({ ts: new Date().toISOString(), level, service, ...(traceId ? { traceId } : {}), ...fields });
    file.write(line + "\n");
    process.stdout.write(line + "\n");
  };
  return {
    debug: (f: Record<string, unknown>) => write("debug", f),
    info: (f: Record<string, unknown>) => write("info", f),
    warn: (f: Record<string, unknown>) => write("warn", f),
    error: (f: Record<string, unknown>) => write("error", f),
  };
}
export type Logger = ReturnType<typeof createLogger>;
