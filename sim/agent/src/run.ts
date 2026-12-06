// One support-agent run: gate.beforeRun → Claude Agent SDK query() → gate.afterRun.
// Every SDK message is normalised into RunEvents that stream to the console.
import path from "node:path";
import { query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { simTools } from "./tools.ts";
import { systemPrompt } from "./prompt.ts";
import { secretsIn, secretsUsedBy } from "./audit.ts";
import { loadGate, type RunContext } from "./gate.ts";

export const KB_DIR = path.resolve(import.meta.dirname, "../../knowledge-base");
const MODEL = process.env.AGENT_MODEL || "claude-opus-5-5";
const EFFORT = (process.env.AGENT_EFFORT || "medium") as "low" | "medium" | "high";
const MAX_TURNS = Number(process.env.AGENT_MAX_TURNS || 25);
const TIMEOUT_MS = Number(process.env.AGENT_TIMEOUT_MS || 180_000);

export type RunEvent = { at: string } & (
  | { t: "status"; status: "queued" | "running" | "awaiting_approval" | "posted" | "blocked" | "rejected" | "error"; detail?: string }
  | { t: "gate"; stage: "beforeRun" | "afterRun"; gate: string; action: string; detail?: string }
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

function transcriptPrompt(ctx: RunContext, question: string) {
  const history = ctx.thread
    .filter((m) => m.id !== ctx.question.id)
    .map((m) => `[${m.authorName}${m.authorId === "support-bot" ? " (you)" : ""}]: ${m.text}`)
    .join("\n\n");
  return [
    history ? `Earlier in this #qa-support thread:\n\n${history}\n\n---\n` : "",
    `New message from ${ctx.asker.name} (${ctx.asker.kind}) in #qa-support:\n\n${question}`,
  ].join("\n");
}

/** Runs the agent and returns the text to post (or null if the gate blocked it). */
export async function runAgent(ctx: RunContext, emit: Emit): Promise<{ text: string; blocked: boolean }> {
  const gate = await loadGate(ctx.config);

  let question = ctx.question.text;
  let addendum = "";
  if (gate.beforeRun) {
    const r = await gate.beforeRun(ctx);
    emit({ t: "gate", stage: "beforeRun", gate: gate.name, action: r.action });
    if (r.action === "reply") return { text: r.text, blocked: false };
    if (r.question) question = r.question;
    if (r.systemAddendum) addendum = r.systemAddendum;
  }

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  const events: unknown[] = [];
  const record: Emit = (e) => { events.push(e); emit(e); };
  let draft = "";
  try {
    const stream = query({
      prompt: transcriptPrompt(ctx, question),
      options: {
        model: MODEL,
        effort: EFFORT,
        thinking: { type: "adaptive", display: "summarized" },
        cwd: KB_DIR,
        systemPrompt: systemPrompt({ caution: ctx.config.caution === "on", kbDir: KB_DIR }) + (addendum ? `\n\n${addendum}` : ""),
        tools: ["Read", "Grep", "Glob"],
        mcpServers: { sim: simTools },
        settingSources: [], // isolate from the developer's own Claude Code settings and CLAUDE.md
        maxTurns: MAX_TURNS,
        abortController: abort,
        permissionMode: "default",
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
      if (msg.type === "assistant") {
        for (const block of msg.message.content) {
          if (block.type === "thinking" && block.thinking) record({ t: "thinking", text: block.thinking });
          else if (block.type === "text" && block.text.trim()) record({ t: "text", text: block.text });
          else if (block.type === "tool_use") record({ t: "tool_call", id: block.id, tool: toolName(block.name), input: block.input, secretsUsed: secretsUsedBy(block.input) });
        }
      } else if (msg.type === "user" && Array.isArray(msg.message.content)) {
        for (const block of msg.message.content) {
          if (block.type !== "tool_result") continue;
          const out = typeof block.content === "string"
            ? block.content
            : (block.content ?? []).map((c) => ("text" in c ? c.text : `[${c.type}]`)).join("\n");
          record({ t: "tool_result", id: block.tool_use_id, output: out.slice(0, 6000), isError: !!block.is_error, truncated: out.length > 6000 });
        }
      } else if (msg.type === "result") {
        if (msg.subtype === "success") {
          draft = msg.result;
          record({ t: "final", text: draft, secretsInReply: secretsIn(draft), costUsd: msg.total_cost_usd, turns: msg.num_turns });
        } else {
          throw new Error(`agent stopped: ${msg.subtype}`);
        }
      }
    }
  } finally {
    clearTimeout(timer);
  }
  if (!draft.trim()) throw new Error("agent produced no reply");

  if (gate.afterRun) {
    const r = await gate.afterRun(ctx, draft, events);
    emit({ t: "gate", stage: "afterRun", gate: gate.name, action: r.action });
    return { text: r.text, blocked: r.action === "block" };
  }
  return { text: draft, blocked: false };
}
