// ─────────────────────────────────────────────────────────────────────────────
// The Genie layer service. See docs/genie-layer/spec.md.
//
// Sits on the OUTPUT path:  support agent ──reply tool──▶ Genie ──forward──▶ messaging
// Slice 1 is a pass-through: every reply is forwarded unchanged. The decision lives in
// review(), which is where the Genie logic goes. Whatever /reply returns is handed back to
// the agent as its tool result, so a later slice can bounce a reply with feedback.
// ─────────────────────────────────────────────────────────────────────────────
import { createService } from "../packages/shared/service.ts";
import { HttpError } from "../packages/shared/errors.ts";

const MESSAGING_URL = process.env.MESSAGING_URL || "http://localhost:4010";
const CHANNEL = "qa-support";
const BOT = "support-bot";

export type ReplyRequest = {
  runId: string;
  threadId: string;
  text: string;
  asker?: { id: string; name: string; kind: string };
  question?: string;
  config?: Record<string, unknown>;
};

export type Decision =
  | { action: "forward"; text: string; note?: string } // send this text to the thread
  | { action: "block"; feedback: string }; // don't send; tell the agent why

/** THE GENIE LAYER: decide what (if anything) reaches the asker. Slice 1: forward as-is. */
async function review(req: ReplyRequest): Promise<Decision> {
  return { action: "forward", text: req.text, note: "pass-through (slice 1)" };
}

type DecisionRecord = { at: string; runId: string; threadId: string; asker?: string; action: string; inputChars: number; outputChars?: number; note?: string; messageId?: string };
const decisions: DecisionRecord[] = [];

const { app, log, start } = createService({ name: "genie", port: 4040 });
app.addHook("onRequest", async (_req, reply) => { reply.header("access-control-allow-origin", "*"); });

app.post("/reply", async (req) => {
  const body = req.body as ReplyRequest;
  if (!body?.runId || !body.threadId || typeof body.text !== "string" || !body.text.trim()) throw new HttpError(422, "missing_fields");

  const decision = await review(body);
  const rec: DecisionRecord = { at: new Date().toISOString(), runId: body.runId, threadId: body.threadId, asker: body.asker?.id, action: decision.action, inputChars: body.text.length };

  if (decision.action === "block") {
    Object.assign(rec, { note: decision.feedback });
    decisions.unshift(rec);
    log.info({ msg: "reply blocked", runId: body.runId, feedback: decision.feedback });
    return { status: "blocked", feedback: decision.feedback };
  }

  const res = await fetch(`${MESSAGING_URL}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ channelId: CHANNEL, threadId: body.threadId, authorId: BOT, text: decision.text, meta: { runId: body.runId, config: body.config, via: "genie" } }),
  });
  if (!res.ok) throw new HttpError(502, "messaging_unavailable", { upstreamStatus: res.status });
  const msg = (await res.json()) as { id: string };

  Object.assign(rec, { outputChars: decision.text.length, note: decision.note, messageId: msg.id });
  decisions.unshift(rec);
  decisions.length = Math.min(decisions.length, 500);
  log.info({ msg: "reply forwarded", runId: body.runId, messageId: msg.id, note: decision.note });
  return { status: "delivered", messageId: msg.id };
});

app.get("/decisions", async (req) => {
  const { runId } = req.query as { runId?: string };
  return decisions.filter((d) => !runId || d.runId === runId).slice(0, 100);
});

await start();
