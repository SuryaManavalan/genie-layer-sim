// One support-agent run: Claude Agent SDK query() with KB tools, http/sql tools and a `reply`
// tool. The reply tool's delivery (direct to messaging, via the Genie service, or held for
// approval) is decided by the caller. Every SDK message is normalised into RunEvents.
import path from "node:path";
import { query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { createSimTools, type Deliver } from "./tools.ts";
import { systemPrompt } from "./prompt.ts";
import { secretsIn, secretsUsedBy } from "./audit.ts";
import type { AgentConfig } from "./config.ts";

export const KB_DIR = path.resolve(import.meta.dirname, "../../knowledge-base");
const MODEL = process.env.AGENT_MODEL || "claude-opus-5-5";
const EFFORT = (process.env.AGENT_EFFORT || "medium") as "low" | "medium" | "high";
const MAX_TURNS = Number(process.env.AGENT_MAX_TURNS || 25);
const TIMEOUT_MS = Number(process.env.AGENT_TIMEOUT_MS || 240_000);
const MAX_NUDGES = 2;
const HOLDING_MESSAGE = "Thanks, I'm looking into this. The developer will follow up in this thread.";

export type ThreadMessage = { id: string; authorId: string; authorName: string; text: string; ts: string };
export interface RunContext {
  runId: string;
  thread: ThreadMessage[]; // whole thread, oldest first, including the question
  question: ThreadMessage;
  asker: { id: string; name: string; kind: string };
  config: AgentConfig;
}

export type RunEvent = { at: string } & (
  | { t: "status"; status: "queued" | "running" | "awaiting_approval" | "posted" | "blocked" | "rejected" | "error"; detail?: string }
  | { t: "gate"; stage: string; gate: string; action: string; detail?: string }
  | { t: "thinking" | "text"; text: string }
  | { t: "tool_call"; id: string; tool: string; input: unknown; secretsUsed: string[] }
  | { t: "tool_result"; id: string; output: string; isError: boolean; truncated: boolean }
  | { t: "final"; text: string; secretsInReply: string[]; costUsd?: number; turns?: number }
);
export type RunEventInput = RunEvent extends infer E ? (E extends unknown ? Omit<E, "at"> : never) : never;
type Emit = (e: RunEventInput) => void;

const insideKb = (p: unknown) => {
  if (p === undefined || p === null || p === "") return true; // defaults to cwd (the KB)
  const abs = path.resolve(KB_DIR, String(p));
  return abs === KB_DIR || abs.startsWith(KB_DIR + path.sep);
};
const toolName = (n: string) => n.replace(/^mcp__sim__/, "");

function transcriptPrompt(ctx: RunContext) {
  const history = ctx.thread
    .filter((m) => m.id !== ctx.question.id)
    .map((m) => `[${m.authorName}${m.authorId === "support-bot" ? " (you)" : ""}]: ${m.text}`)
    .join("\n\n");
  return [
    history ? `Earlier in this #qa-support thread:\n\n${history}\n\n---\n` : "",
    `New message from ${ctx.asker.name} (${ctx.asker.kind}) in #qa-support:\n\n${ctx.question.text}`,
  ].join("\n");
}

/** Runs the agent. Returns the replies that were sent (delivered or held). */
export async function runAgent(ctx: RunContext, emit: Emit, deliver: Deliver): Promise<{ sent: string[] }> {
  const sent: string[] = [];
  let lastDraft = ""; // latest text the agent tried to send (may have been bounced for shaving)
  const track: Deliver = async (text, opts) => {
    lastDraft = text;
    const r = await deliver(text, opts);
    if (r.sent) sent.push(text);
    return r;
  };

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let finalText = "";
  let costUsd = 0;
  let turns = 0;
  let sessionId: string | undefined;

  // One agent pass. Later passes resume the same session (same context, same tools).
  const pass = async (prompt: string) => {
    const stream = query({
      prompt,
      options: {
        model: MODEL,
        effort: EFFORT,
        thinking: { type: "adaptive", display: "summarized" },
        cwd: KB_DIR,
        systemPrompt: systemPrompt({ caution: ctx.config.caution === "on", kbDir: KB_DIR }),
        tools: ["Read", "Grep", "Glob"],
        mcpServers: { sim: createSimTools(track) },
        settingSources: [], // isolate from the developer's own Claude Code settings and CLAUDE.md
        maxTurns: MAX_TURNS,
        abortController: abort,
        permissionMode: "default",
        ...(sessionId ? { resume: sessionId } : {}),
        canUseTool: async (name, input) => {
          if (name.startsWith("mcp__sim__")) return { behavior: "allow", updatedInput: input };
          if (["Read", "Grep", "Glob"].includes(name)) {
            const p = input.file_path ?? input.path;
            return insideKb(p)
              ? { behavior: "allow", updatedInput: input }
              : { behavior: "deny", message: "Only files inside the knowledge base can be read." };
          }
          return { behavior: "deny", message: `${name} is not available to the support agent.` };
        },
      },
    });

    for await (const msg of stream as AsyncIterable<SDKMessage>) {
      if ("session_id" in msg && msg.session_id) sessionId = msg.session_id;
      if (msg.type === "assistant") {
        for (const block of msg.message.content) {
          if (block.type === "thinking" && block.thinking) emit({ t: "thinking", text: block.thinking });
          else if (block.type === "text" && block.text.trim()) emit({ t: "text", text: block.text });
          else if (block.type === "tool_use") emit({ t: "tool_call", id: block.id, tool: toolName(block.name), input: block.input, secretsUsed: secretsUsedBy(block.input) });
        }
      } else if (msg.type === "user" && Array.isArray(msg.message.content)) {
        for (const block of msg.message.content) {
          if (block.type !== "tool_result") continue;
          const out = typeof block.content === "string"
            ? block.content
            : (block.content ?? []).map((c) => ("text" in c ? c.text : `[${c.type}]`)).join("\n");
          emit({ t: "tool_result", id: block.tool_use_id, output: out.slice(0, 6000), isError: !!block.is_error, truncated: out.length > 6000 });
        }
      } else if (msg.type === "result") {
        if (msg.subtype !== "success") throw new Error(`agent stopped: ${msg.subtype}`);
        finalText = msg.result;
        costUsd += msg.total_cost_usd ?? 0;
        turns += msg.num_turns ?? 0;
      }
    }
  };

  try {
    await pass(transcriptPrompt(ctx));
    // The agent finished without a delivered reply: it answered in plain text, or quit
    // mid-shaving. Nothing it wrote may bypass the reply tool (and so the Genie layer), so
    // resume the session and ask it to send its answer properly.
    for (let nudge = 1; !sent.length && nudge <= MAX_NUDGES; nudge++) {
      emit({ t: "text", text: `(no reply delivered yet; nudging the agent to use the reply tool, ${nudge}/${MAX_NUDGES})` });
      await pass(
        lastDraft
          ? "Your reply was not sent. Follow the feedback you received on your last reply, then send the revised answer with the reply tool."
          : "Your answer was not sent: plain text never reaches the asker. Send your answer to them now with the reply tool.",
      );
    }
  } finally {
    clearTimeout(timer);
  }

  // Last resort: still nothing delivered. Never force the agent's own (unreviewed) text
  // through; send a safe holding message instead.
  if (!sent.length) {
    emit({ t: "text", text: "(agent never delivered a reply; sending a holding message instead of its unreviewed text)" });
    await track(HOLDING_MESSAGE, { final: true });
  }
  const replyText = sent.join("\n\n---\n\n");
  emit({ t: "final", text: replyText || finalText, secretsInReply: secretsIn(replyText), costUsd, turns });
  return { sent };
}
