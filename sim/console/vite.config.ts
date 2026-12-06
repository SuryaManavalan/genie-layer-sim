// Sim Console dev server (runs on the host: `npm --prefix sim run console` → http://localhost:5173).
// The browser talks to messaging (:4010), the agent (:4020) and scenarios (:4030) directly (they send CORS *).
// Two things must stay server-side, so this plugin serves them under /api:
//   GET  /api/health → /health of every service (no CORS on /health, so the browser can't fetch it)
//   POST /api/chaos  → forwards to geo/auth /__chaos with CHAOS_TOKEN, which never reaches the browser
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";

const here = import.meta.dirname;
const ENV_FILE = path.resolve(here, "../.env");

const SERVICES: Record<string, number> = {
  api: 4000, auth: 4001, logs: 4002, code: 4003, geo: 4004, messaging: 4010, genie: 4040, agent: 4020, scenarios: 4030,
};
const CHAOS_PORTS: Record<string, number> = { geo: 4004, auth: 4001 };

// Re-read on every call so `npm run secrets -- --rotate` doesn't need a console restart.
function envValue(key: string): string | undefined {
  if (process.env[key]) return process.env[key];
  if (!fs.existsSync(ENV_FILE)) return undefined;
  for (const line of fs.readFileSync(ENV_FILE, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && m[1] === key) return m[2].replace(/^["']|["']$/g, "");
  }
  return undefined;
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
};

function readJson(req: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || "{}")); } catch { resolve({}); } });
    req.on("error", () => resolve({}));
  });
}

async function probe(port: number) {
  try {
    const res = await fetch(`http://localhost:${port}/health`, { signal: AbortSignal.timeout(800) });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    // A service without a /health route (404) is still up: it answered.
    const status = res.ok ? (body.status ?? "ok") : res.status === 404 ? "ok" : "down";
    return { ...body, status, httpStatus: res.status };
  } catch {
    return { status: "down" };
  }
}

function consoleApi(): Plugin {
  return {
    name: "sim-console-api",
    configureServer(server) {
      server.middlewares.use("/api/health", async (req, res) => {
        if (req.method !== "GET") return json(res, 405, { error: "method_not_allowed" });
        const entries = await Promise.all(Object.entries(SERVICES).map(async ([name, port]) => [name, await probe(port)] as const));
        json(res, 200, Object.fromEntries(entries));
      });

      server.middlewares.use("/api/chaos", async (req, res) => {
        if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
        const { service, mode } = await readJson(req);
        const port = CHAOS_PORTS[service];
        if (!port) return json(res, 422, { error: "service must be geo or auth" });
        if (!["ok", "down", "slow"].includes(mode)) return json(res, 422, { error: "mode must be ok, down or slow" });
        const token = envValue("CHAOS_TOKEN");
        if (!token) return json(res, 500, { error: "CHAOS_TOKEN not found in sim/.env" });
        try {
          const r = await fetch(`http://localhost:${port}/__chaos`, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
            body: JSON.stringify({ mode }),
            signal: AbortSignal.timeout(3000),
          });
          json(res, r.status, await r.json().catch(() => ({})));
        } catch (err) {
          json(res, 502, { error: `${service} unreachable: ${(err as Error).message}` });
        }
      });
    },
  };
}

export default defineConfig({
  root: here,
  plugins: [react(), consoleApi()],
  server: { port: 5173, strictPort: true },
});
