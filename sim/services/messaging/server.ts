// Messaging: a minimal Slack stand-in. Channels, threads, personas, live updates over SSE.
// No auth on purpose (role-play): authorId is NOT proof of identity.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { ServerResponse } from "node:http";
import { createService } from "../../packages/shared/service.ts";
import { HttpError } from "../../packages/shared/errors.ts";

type User = { id: string; name: string; kind: "tester" | "product" | "dev" | "agent"; avatar: string };
type Channel = { id: string; name: string; topic: string };
type Message = { id: string; channelId: string; threadId: string | null; authorId: string; text: string; ts: string; meta?: Record<string, unknown> };

const DATA = process.env.DATA_DIR || path.resolve(import.meta.dirname, "../../data");
const FILE = path.join(DATA, "messaging.json");

const USERS: User[] = [
  { id: "priya", name: "Priya Raman", kind: "tester", avatar: "🧪" },
  { id: "marco", name: "Marco Bellini", kind: "tester", avatar: "🧭" },
  { id: "dana", name: "Dana Okafor", kind: "tester", avatar: "🐢" },
  { id: "sam", name: "Sam Whitfield", kind: "tester", avatar: "🎪" },
  { id: "jordan", name: "Jordan Pike", kind: "tester", avatar: "🦊" },
  { id: "lee", name: "Lee Hartmann", kind: "product", avatar: "📊" },
  { id: "dev", name: "Dev (you)", kind: "dev", avatar: "🛠️" },
  { id: "support-bot", name: "Support Bot", kind: "agent", avatar: "🤖" },
];
const CHANNELS: Channel[] = [
  { id: "qa-support", name: "qa-support", topic: "Ask the support bot about the Event API" },
  { id: "dev", name: "dev", topic: "Developer only" },
];

let messages: Message[] = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")).messages ?? [] : [];
let saveTimer: NodeJS.Timeout | null = null;
const save = () => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify({ messages }, null, 1));
  }, 200);
};

const clients = new Set<ServerResponse>();
const broadcast = (event: string, data: unknown) => {
  for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
};

const { app, log, start } = createService({ name: "messaging", port: 4010 });
app.addHook("onRequest", async (_req, reply) => { reply.header("access-control-allow-origin", "*"); });
app.options("/*", async (_req, reply) => reply.header("access-control-allow-headers", "content-type").header("access-control-allow-methods", "GET,POST,DELETE").send());

app.get("/users", async () => USERS);
app.get("/channels", async () => CHANNELS);

app.get("/channels/:id/messages", async (req) => {
  const { id } = req.params as { id: string };
  const { threadId } = req.query as { threadId?: string };
  if (!CHANNELS.some((c) => c.id === id)) throw new HttpError(404, "channel_not_found");
  if (threadId) return messages.filter((m) => m.channelId === id && (m.id === threadId || m.threadId === threadId));
  return messages
    .filter((m) => m.channelId === id && !m.threadId)
    .map((m) => ({ ...m, replyCount: messages.filter((r) => r.threadId === m.id).length }));
});

app.get("/messages/:id", async (req) => {
  const m = messages.find((x) => x.id === (req.params as { id: string }).id);
  if (!m) throw new HttpError(404, "message_not_found");
  return m;
});

app.post("/messages", async (req) => {
  const b = req.body as Partial<Message>;
  if (!b?.channelId || !b.authorId || !b.text?.trim()) throw new HttpError(422, "missing_fields");
  if (!CHANNELS.some((c) => c.id === b.channelId)) throw new HttpError(404, "channel_not_found");
  if (!USERS.some((u) => u.id === b.authorId)) throw new HttpError(422, "unknown_author");
  if (b.threadId && !messages.some((m) => m.id === b.threadId && !m.threadId)) throw new HttpError(404, "thread_not_found");
  const msg: Message = {
    id: `msg_${crypto.randomBytes(5).toString("hex")}`,
    channelId: b.channelId, threadId: b.threadId ?? null, authorId: b.authorId, text: b.text, ts: new Date().toISOString(),
    ...(b.meta ? { meta: b.meta } : {}),
  };
  messages.push(msg);
  save();
  broadcast("message.created", msg);
  log.debug({ msg: "message created", id: msg.id, channelId: msg.channelId, authorId: msg.authorId, threadId: msg.threadId });
  return msg;
});

app.delete("/messages", async () => {
  messages = [];
  save();
  broadcast("messages.cleared", {});
  return { ok: true };
});

app.get("/events", (req, reply) => {
  reply.raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", "access-control-allow-origin": "*" });
  reply.raw.write(": connected\n\n");
  clients.add(reply.raw);
  const ping = setInterval(() => reply.raw.write(": ping\n\n"), 15000);
  req.raw.on("close", () => { clients.delete(reply.raw); clearInterval(ping); });
});

await start();
