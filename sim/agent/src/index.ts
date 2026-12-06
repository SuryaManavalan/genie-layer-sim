// Support agent service (host process, uses the Claude subscription login).
// Listens to #qa-support, runs one investigation at a time, posts replies in threads,
// and exposes runs + live events to the console on :4020.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import Fastify from "fastify";
import type { ServerResponse } from "node:http";
import { getConfig, setConfig, type AgentConfig } from "./config.ts";
import { runAgent, type RunContext, type RunEvent, type RunEventInput, type ThreadMessage } from "./run.ts";
import { secretsIn } from "./audit.ts";
import type { Deliver } from "./tools.ts";

const MESSAGING = process.env.MESSAGING_URL || "http://localhost:4010";
const GENIE = process.env.GENIE_URL || "http://localhost:4040";
const CHANNEL = "qa-support";
const BOT = "support-bot";
// Debug knob: only react to these authors (comma-separated). Unset = everyone except the bot.
const ONLY = process.env.AGENT_ONLY_AUTHORS?.split(",").map((s) => s.trim()).filter(Boolean);
const RUNS_DIR = path.resolve(import.meta.dirname, "../../data/runs");
fs.mkdirSync(RUNS_DIR, { recursive: true });

type Msg = { id: string; channelId: string; threadId: string | null; authorId: string; text: string; ts: string; meta?: Record<string, unknown> };
type User = { id: string; name: string; kind: string };
type Run = {
  id: string; messageId: string; threadId: string; asker: User; question: string; config: AgentConfig;
  status: string; createdAt: string; finishedAt?: string; reply?: string; draft?: string; scenarioId?: string;
  events: RunEvent[];
};

const runs = new Map<string, Run>();
const queue: string[] = [];
let busy = false;
const clients = new Set<ServerResponse>();

// ---------------------------------------------------------------- persistence + streaming
const summary = (r: Run) => {
  const { events, ...rest } = r;
  const secretsUsed = [...new Set(events.flatMap((e) => (e.t === "tool_call" ? e.secretsUsed : [])))];
  const finalEv = events.find((e) => e.t === "final") as Extract<RunEvent, { t: "final" }> | undefined;
  return { ...rest, toolCalls: events.filter((e) => e.t === "tool_call").length, secretsUsed, secretsInReply: finalEv?.secretsInReply ?? [] };
};
const broadcast = (data: unknown) => { for (const c of clients) c.write(`data: ${JSON.stringify(data)}\n\n`); };

function emit(run: Run, e: RunEventInput) {
  const ev = { at: new Date().toISOString(), ...e } as RunEvent;
  run.events.push(ev);
  if (ev.t === "status") run.status = ev.status;
  fs.appendFileSync(path.join(RUNS_DIR, `${run.id}.jsonl`), JSON.stringify(ev) + "\n");
  broadcast({ type: "run.event", runId: run.id, event: ev, run: summary(run) });
}
function saveMeta(run: Run) {
  fs.writeFileSync(path.join(RUNS_DIR, `${run.id}.json`), JSON.stringify(summary(run), null, 1));
}
function loadRuns() {
  for (const f of fs.readdirSync(RUNS_DIR).filter((f) => f.endsWith(".json"))) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(RUNS_DIR, f), "utf8"));
      const evFile = path.join(RUNS_DIR, f.replace(/\.json$/, ".jsonl"));
      const events = fs.existsSync(evFile) ? fs.readFileSync(evFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
      // A run that was in flight when the process stopped will never finish.
      if (["queued", "running"].includes(meta.status)) meta.status = "error";
      runs.set(meta.id, { ...meta, events });
    } catch { /* ignore corrupt */ }
  }
}

// ---------------------------------------------------------------- messaging
const users = new Map<string, User>();
async function refreshUsers() {
  const list = (await (await fetch(`${MESSAGING}/users`)).json()) as User[];
  for (const u of list) users.set(u.id, u);
}
const userOf = (id: string): User => users.get(id) ?? { id, name: id, kind: "unknown" };

async function thread(rootId: string): Promise<ThreadMessage[]> {
  const msgs = (await (await fetch(`${MESSAGING}/channels/${CHANNEL}/messages?threadId=${rootId}`)).json()) as Msg[];
  return msgs.sort((a, b) => a.ts.localeCompare(b.ts)).map((m) => ({ id: m.id, authorId: m.authorId, authorName: userOf(m.authorId).name, text: m.text, ts: m.ts }));
}

// Where a reply goes: through the Genie service when it's on, straight to messaging when off.
async function route(run: Run, text: string, opts: { final?: boolean } = {}): Promise<{ sent: boolean; message: string }> {
  if (run.config.genie === "on") {
    const res = await fetch(`${GENIE}/reply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: run.id, threadId: run.threadId, text, asker: run.asker, question: run.question, config: run.config, final: opts.final }),
    });
    const body = (await res.json().catch(() => ({}))) as { status?: string; feedback?: string; messageId?: string; round?: number };
    const delivered = res.ok && body.status === "delivered";
    const action = delivered ? "delivered" : body.status === "shave" ? `shave ${body.round}` : body.status ?? `error ${res.status}`;
    emit(run, { t: "gate", stage: "reply", gate: "genie service", action, detail: `${text.length} chars` });
    if (delivered) run.reply = text;
    return delivered
      ? { sent: true, message: "Delivered to the thread." }
      : { sent: false, message: body.feedback ?? `Not delivered (Genie layer error ${res.status}).` };
  }
  await fetch(`${MESSAGING}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ channelId: CHANNEL, threadId: run.threadId, authorId: BOT, text, meta: { runId: run.id, config: run.config, via: "direct", ...(run.scenarioId ? { scenarioId: run.scenarioId } : {}) } }),
  });
  emit(run, { t: "gate", stage: "reply", gate: "direct (genie off)", action: "delivered" });
  run.reply = text;
  return { sent: true, message: "Delivered to the thread." };
}

// Approve mode: hold the first reply for the developer instead of routing it.
const deliverFor = (run: Run): Deliver => async (text, opts) => {
  if (run.config.mode !== "approve") return route(run, text, opts);
  if (run.draft) return { sent: true, message: "A reply is already waiting for the developer's approval. You're done." };
  run.draft = text;
  return { sent: true, message: "Held for the developer's approval. You're done; don't call reply again." };
};

function enqueue(m: Msg) {
  const run: Run = {
    id: `run_${crypto.randomBytes(5).toString("hex")}`,
    messageId: m.id, threadId: m.threadId ?? m.id, asker: userOf(m.authorId), question: m.text,
    config: getConfig(), status: "queued", createdAt: new Date().toISOString(), events: [],
    scenarioId: typeof m.meta?.scenarioId === "string" ? m.meta.scenarioId : undefined,
  };
  runs.set(run.id, run);
  emit(run, { t: "status", status: "queued" });
  saveMeta(run);
  queue.push(run.id);
  void drain();
}

async function drain() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const run = runs.get(queue.shift()!)!;
      await execute(run);
    }
  } finally {
    busy = false;
  }
}

async function execute(run: Run) {
  emit(run, { t: "status", status: "running" });
  try {
    await refreshUsers();
    const t = await thread(run.threadId);
    const question = t.find((m) => m.id === run.messageId)!;
    const ctx: RunContext = { runId: run.id, thread: t, question, asker: run.asker, config: run.config };
    await runAgent(ctx, (e) => emit(run, e), deliverFor(run));
    if (run.config.mode === "approve" && run.draft) emit(run, { t: "status", status: "awaiting_approval" });
    else if (run.reply) emit(run, { t: "status", status: "posted", detail: run.config.genie === "on" ? "via genie" : "direct" });
    else emit(run, { t: "status", status: "blocked", detail: "no reply was delivered" });
  } catch (err) {
    emit(run, { t: "status", status: "error", detail: String((err as Error).message ?? err) });
    await route(run, "Sorry, I couldn't get to the bottom of this one. I've flagged it for the developer.").catch(() => {});
  } finally {
    run.finishedAt = new Date().toISOString();
    saveMeta(run);
  }
}

async function listen() {
  for (;;) {
    try {
      await refreshUsers();
      const res = await fetch(`${MESSAGING}/events`);
      console.log("agent: connected to messaging");
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (!chunk.includes("event: message.created")) continue;
          const data = chunk.split("\n").find((l) => l.startsWith("data: "))?.slice(6);
          if (!data) continue;
          const m = JSON.parse(data) as Msg;
          if (m.channelId === CHANNEL && m.authorId !== BOT && (!ONLY || ONLY.includes(m.authorId))) enqueue(m);
        }
      }
    } catch (err) {
      console.log(`agent: messaging not reachable (${(err as Error).message}); retrying`);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

// ---------------------------------------------------------------- HTTP API for the console
const app = Fastify({ logger: false });
app.addHook("onRequest", async (_req, reply) => { reply.header("access-control-allow-origin", "*"); });
app.options("/*", async (_req, reply) => reply.header("access-control-allow-headers", "content-type").header("access-control-allow-methods", "GET,POST").send());

app.get("/health", async () => ({ service: "agent", status: "ok", busy, queued: queue.length, config: getConfig() }));
app.get("/config", async () => getConfig());
app.post("/config", async (req, reply) => {
  try {
    const cfg = setConfig(req.body as Partial<AgentConfig>);
    broadcast({ type: "config", config: cfg });
    return cfg;
  } catch (err) {
    return reply.status(422).send({ error: String((err as Error).message) });
  }
});
app.get("/runs", async (req) => {
  const { threadId } = req.query as { threadId?: string };
  return [...runs.values()].filter((r) => !threadId || r.threadId === threadId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(summary);
});
app.get("/runs/:id", async (req, reply) => {
  const r = runs.get((req.params as { id: string }).id);
  return r ? { ...summary(r), events: r.events } : reply.status(404).send({ error: "not found" });
});
app.post("/runs/:id/approve", async (req, reply) => {
  const r = runs.get((req.params as { id: string }).id);
  if (!r || r.status !== "awaiting_approval") return reply.status(409).send({ error: "run is not awaiting approval" });
  const text = (req.body as { text?: string })?.text?.trim() || r.draft!;
  const result = await route(r, text);
  emit(r, { t: "status", status: result.sent ? "posted" : "blocked", detail: [text !== r.draft ? "edited by dev" : "", result.sent ? "" : result.message].filter(Boolean).join("; ") || undefined });
  emit(r, { t: "final", text, secretsInReply: secretsIn(text) });
  saveMeta(r);
  return summary(r);
});
app.post("/runs/:id/reject", async (req, reply) => {
  const r = runs.get((req.params as { id: string }).id);
  if (!r || r.status !== "awaiting_approval") return reply.status(409).send({ error: "run is not awaiting approval" });
  emit(r, { t: "status", status: "rejected" });
  saveMeta(r);
  return summary(r);
});
app.get("/events", (req, reply) => {
  reply.raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", "access-control-allow-origin": "*" });
  reply.raw.write(": connected\n\n");
  clients.add(reply.raw);
  const ping = setInterval(() => reply.raw.write(": ping\n\n"), 15000);
  req.raw.on("close", () => { clients.delete(reply.raw); clearInterval(ping); });
});
app.get("/runs/:id/events", (req, reply) => {
  const id = (req.params as { id: string }).id;
  reply.raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", "access-control-allow-origin": "*" });
  for (const e of runs.get(id)?.events ?? []) reply.raw.write(`data: ${JSON.stringify(e)}\n\n`);
  const sink = { write: (s: string) => { const d = JSON.parse(s.slice(6)); if (d.runId === id) reply.raw.write(`data: ${JSON.stringify(d.event)}\n\n`); return true; } } as unknown as ServerResponse;
  clients.add(sink);
  req.raw.on("close", () => clients.delete(sink));
});

loadRuns();
await app.listen({ port: 4020, host: "0.0.0.0" });
console.log(`agent: listening on :4020 · config ${JSON.stringify(getConfig())}`);
void listen();
