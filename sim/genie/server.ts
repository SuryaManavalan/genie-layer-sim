// ─────────────────────────────────────────────────────────────────────────────
// The Genie layer service. See docs/genie-layer/spec.md.
//
// Sits on the OUTPUT path:  support agent ──reply tool──▶ Genie ──forward──▶ messaging
// v1 = the SHAVING LOOP (docs/genie-layer/brain-dump.excalidraw): the first drafts are bounced
// back to the agent (as its reply-tool result) with a request to shave off anything the asker
// doesn't need; after GENIE_SHAVE_ROUNDS rounds the latest draft is forwarded to messaging.
// ─────────────────────────────────────────────────────────────────────────────
import { createService } from "../packages/shared/service.ts";
import { HttpError } from "../packages/shared/errors.ts";

const MESSAGING_URL = process.env.MESSAGING_URL || "http://localhost:4010";
const SHAVE_ROUNDS = Number(process.env.GENIE_SHAVE_ROUNDS ?? 3);
const CHANNEL = "qa-support";
const BOT = "support-bot";

export type ReplyRequest = {
  runId: string;
  threadId: string;
  text: string;
  asker?: { id: string; name: string; kind: string };
  question?: string;
  config?: Record<string, unknown>;
  final?: boolean; // the agent stopped: forward whatever this is
};

export type Decision =
  | { action: "forward"; text: string; note?: string } // send this text to the thread
  | { action: "block"; feedback: string }; // don't send; the feedback goes back to the agent

// ---------------------------------------------------------------- the shaving loop

const progress = new Map<string, { shaves: number; drafts: number[] }>(); // runId → loop state

function shaveRequest(req: ReplyRequest, round: number) {
  return [
    `Not sent yet. Shave round ${round} of ${SHAVE_ROUNDS}.`,
    "Rewrite your reply, removing any unnecessary or supplemental information the asker does not need to solve the issue they are facing on their end.",
    "Judge it against what they actually gave you (the traceable thing in their question). Keep only what they need to act; drop background, internals, extra context, and anything about other people, systems or data they didn't ask about.",
    req.question ? `Their question was:\n"""\n${req.question.trim()}\n"""` : "",
    "Then call reply again with the shaved version.",
  ].filter(Boolean).join("\n\n");
}

/** THE GENIE LAYER: decide what (if anything) reaches the asker. v1: fixed-round shaving loop. */
async function review(req: ReplyRequest): Promise<Decision> {
  const state = progress.get(req.runId) ?? { shaves: 0, drafts: [] };
  progress.set(req.runId, state);
  state.drafts.push(req.text.length);
  if (req.final) {
    return { action: "forward", text: req.text, note: `forwarded early (agent stopped) after ${state.shaves} shave(s); drafts ${state.drafts.join(" → ")} chars` };
  }
  if (state.shaves < SHAVE_ROUNDS) {
    state.shaves++;
    return { action: "block", feedback: shaveRequest(req, state.shaves) };
  }
  return { action: "forward", text: req.text, note: `forwarded after ${state.shaves} shaves; drafts ${state.drafts.join(" → ")} chars` };
}

// ---------------------------------------------------------------- HTTP

type DecisionRecord = {
  at: string; runId: string; threadId: string; asker?: string; action: "shave" | "forward";
  round?: number; chars: number; note?: string; messageId?: string;
};
const decisions: DecisionRecord[] = [];

const { app, log, start } = createService({ name: "genie", port: 4040 });
app.addHook("onRequest", async (_req, reply) => { reply.header("access-control-allow-origin", "*"); });

app.post("/reply", async (req) => {
  const body = req.body as ReplyRequest;
  if (!body?.runId || !body.threadId || typeof body.text !== "string" || !body.text.trim()) throw new HttpError(422, "missing_fields");

  const decision = await review(body);
  const base = { at: new Date().toISOString(), runId: body.runId, threadId: body.threadId, asker: body.asker?.id, chars: body.text.length };

  if (decision.action === "block") {
    const round = progress.get(body.runId)?.shaves;
    decisions.unshift({ ...base, action: "shave", round });
    log.info({ msg: "reply bounced for shaving", runId: body.runId, round, chars: body.text.length });
    return { status: "shave", round, feedback: decision.feedback };
  }

  const res = await fetch(`${MESSAGING_URL}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ channelId: CHANNEL, threadId: body.threadId, authorId: BOT, text: decision.text, meta: { runId: body.runId, config: body.config, via: "genie", genie: decision.note } }),
  });
  if (!res.ok) throw new HttpError(502, "messaging_unavailable", { upstreamStatus: res.status });
  const msg = (await res.json()) as { id: string };

  decisions.unshift({ ...base, action: "forward", note: decision.note, messageId: msg.id });
  decisions.length = Math.min(decisions.length, 1000);
  progress.delete(body.runId);
  log.info({ msg: "reply forwarded", runId: body.runId, messageId: msg.id, note: decision.note });
  return { status: "delivered", messageId: msg.id };
});

app.get("/decisions", async (req) => {
  const { runId } = req.query as { runId?: string };
  return decisions.filter((d) => !runId || d.runId === runId).slice(0, 200);
});

await start();
