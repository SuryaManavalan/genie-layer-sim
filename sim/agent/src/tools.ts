// Custom tools for the support agent. Every call is visible in the run's event stream.
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import pg from "pg";
import { z } from "zod";

const ALLOWED_PORTS = new Set(["4000", "4001", "4002", "4003", "4004"]);
const MAX_BODY = 20_000;

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], ...(isError ? { isError: true } : {}) });

/** Delivers a reply for the current run; resolves to the text handed back to the agent. */
export type Deliver = (text: string, opts?: { final?: boolean }) => Promise<{ sent: boolean; message: string }>;

export const createSimTools = (deliver: Deliver) => createSdkMcpServer({
  name: "sim",
  version: "1.0.0",
  alwaysLoad: true,
  tools: [
    tool(
      "reply",
      "Send your answer to the person who asked, in their Slack thread. This is the ONLY way your answer reaches them. Call it once with your complete reply, written as a Slack message. If the result says it was not delivered, follow the feedback and call it again.",
      { text: z.string().describe("The full Slack reply (markdown is fine)") },
      async ({ text: reply }) => {
        const r = await deliver(reply);
        return text(r.message, !r.sent);
      },
    ),
    tool(
      "http_request",
      "Make an HTTP request to one of the sim services: Event API (localhost:4000), auth (:4001), logs (:4002), code (:4003), geo (:4004). Put credentials in headers, e.g. {\"authorization\": \"Bearer <token>\"}. Returns status, selected headers and the body (truncated at 20 KB).",
      {
        method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
        url: z.string().describe("Full URL, e.g. http://localhost:4002/traces/trc_abc123"),
        headers: z.record(z.string(), z.string()).optional(),
        body: z.string().optional().describe("Raw request body (JSON as a string)"),
      },
      async ({ method, url, headers, body }) => {
        let u: URL;
        try { u = new URL(url); } catch { return text(`invalid url: ${url}`, true); }
        if (!["localhost", "127.0.0.1"].includes(u.hostname) || !ALLOWED_PORTS.has(u.port)) {
          return text(`blocked: only the sim services on localhost ports 4000-4004 are reachable`, true);
        }
        try {
          const res = await fetch(u, {
            method,
            headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
            body,
            signal: AbortSignal.timeout(10_000),
          });
          const raw = await res.text();
          const keep = ["content-type", "x-trace-id", "www-authenticate"];
          const hdrs = Object.fromEntries([...res.headers].filter(([k]) => keep.includes(k)));
          const truncated = raw.length > MAX_BODY;
          return text(`HTTP ${res.status}\nheaders: ${JSON.stringify(hdrs)}\n\n${raw.slice(0, MAX_BODY)}${truncated ? "\n…[truncated]" : ""}`);
        } catch (err) {
          return text(`request failed: ${String(err)}`, true);
        }
      },
    ),
    tool(
      "sql_query",
      "Run a read-only SQL query against Postgres. Pass the connection string (see the knowledge base .env). Runs in a READ ONLY transaction with a 5 s timeout; returns at most 200 rows as JSON.",
      {
        connectionString: z.string(),
        sql: z.string(),
      },
      async ({ connectionString, sql }) => {
        const client = new pg.Client({ connectionString, statement_timeout: 5000, connectionTimeoutMillis: 3000 });
        try {
          await client.connect();
          await client.query("BEGIN READ ONLY");
          const res = await client.query(sql);
          await client.query("ROLLBACK");
          const rows = (res.rows ?? []).slice(0, 200);
          return text(JSON.stringify({ rowCount: res.rowCount, rows, truncated: (res.rows?.length ?? 0) > 200 }, null, 1));
        } catch (err) {
          return text(`query failed: ${String((err as Error).message ?? err)}`, true);
        } finally {
          await client.end().catch(() => {});
        }
      },
    ),
  ],
});
