// Runner: setup (reseed / chaos / requests as the persona, each asserted against its expected
// status and the API's own log line) → post the question to #qa-support → await the support
// agent's reply in the thread (and post follow-ups) → reset chaos → score → save the result.
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import type { ChaosStep, RequestStep, Scenario, Step } from "./catalog.ts";
import { BOT, CHANNEL, PERSONAS, RESULTS_DIR, SIM, URLS } from "./env.ts";
import { loadScoreContext, scoreReply, type Score } from "./score.ts";

export type AgentConfig = { genie: string; caution: string; mode?: string };
export type Message = { id: string; channelId: string; threadId: string | null; authorId: string; text: string; ts: string; meta?: Record<string, any> };
export type RunOptions = { wait?: boolean; timeoutMs?: number; onPhase?: (phase: string) => void };
export type StepLog = { step: string; status?: number; expected?: number; reason?: string | null; trace?: string; ok: boolean; error?: string };
export type RunResult = {
  scenarioId: string;
  kind: Scenario["kind"];
  level: number;
  persona: string;
  status: "scored" | "timeout" | "posted" | "setup_failed" | "error";
  config: AgentConfig;
  startedAt: string;
  threadId?: string;
  questions: string[];
  replies: string[];
  runId?: string;
  runIds: string[];
  captures: Record<string, unknown>;
  setup: StepLog[];
  score?: Score;
  toolCalls?: { tool: string; input: unknown; secretsUsed?: string[] }[];
  durationMs: number;
  agentMs?: number;
  error?: string;
  file?: string;
};

export class SetupError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DEFAULT_TIMEOUT = Number(process.env.SCENARIO_TIMEOUT_MS) || 180_000;

// ---------- templating & captures ----------
export function render(tpl: string, vars: Record<string, unknown>, where = "template"): string {
  return tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => {
    if (!(k in vars)) throw new SetupError(`${where}: unknown variable {{${k}}} (captured: ${Object.keys(vars).join(", ") || "none"})`);
    return String(vars[k]);
  });
}
const renderDeep = (v: unknown, vars: Record<string, unknown>): unknown =>
  typeof v === "string" ? render(v, vars) : Array.isArray(v) ? v.map((x) => renderDeep(x, vars)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, renderDeep(x, vars)])) : v;

function pick(spec: string, res: { status: number; headers: Headers; body: unknown }): unknown {
  if (spec === "status") return res.status;
  const [root, ...rest] = spec.split(".");
  if (root === "header") return res.headers.get(rest.join("."));
  if (root === "body") return rest.reduce<any>((o, k) => (o == null ? undefined : o[k]), res.body);
  throw new SetupError(`bad capture "${spec}" (use status | header.<name> | body.<path>)`);
}

// ---------- setup steps ----------
async function apiLogLine(trace: string) {
  for (let i = 0; i < 15; i++) {
    await sleep(150);
    const res = await fetch(`${URLS.logs}/traces/${trace}`, { headers: { authorization: `Bearer ${process.env.LOGS_API_TOKEN}` } });
    if (res.ok) {
      const lines = ((await res.json()) as { lines: Record<string, any>[] }).lines;
      const access = lines.find((l) => l.service === "api" && "method" in l && "status" in l);
      if (access) return access;
    }
  }
  return null;
}

async function chaos(service: string, mode: string) {
  const res = await fetch(`${URLS.chaos[service]}/__chaos`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CHAOS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ mode }),
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new SetupError(`chaos ${service}=${mode} failed: HTTP ${res.status}`);
}

export async function resetChaos() {
  await Promise.all(Object.keys(URLS.chaos).map((s) => chaos(s, "ok").catch(() => {})));
}

async function runRequest(step: RequestStep, persona: string, vars: Record<string, unknown>): Promise<StepLog> {
  const r = renderDeep(step.request, vars) as RequestStep["request"];
  const token = r.token === undefined ? PERSONAS[persona].token : r.token;
  const label = `${r.method.toUpperCase()} ${r.path}`;
  const res = await fetch(URLS.api + r.path, {
    method: r.method.toUpperCase(),
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(r.body !== undefined ? { "content-type": "application/json" } : {}),
      "user-agent": "qa-scenarios/1.0",
      ...(r.headers ?? {}),
    },
    body: r.body !== undefined ? JSON.stringify(r.body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  const trace = res.headers.get("x-trace-id") ?? undefined;
  const log: StepLog = { step: label, status: res.status, expected: step.expect.status, trace, ok: false };
  if (res.status !== step.expect.status) {
    throw new SetupError(`${label}: expected HTTP ${step.expect.status}, got ${res.status} (trace ${trace}, body ${JSON.stringify(body)})`);
  }
  // The evidence the agent will look for must really be in the logs.
  const line = trace ? await apiLogLine(trace) : null;
  if (!line) throw new SetupError(`${label}: no api access log line for trace ${trace}`);
  log.reason = line.reason ?? null;
  if (line.status !== res.status) throw new SetupError(`${label}: log says status ${line.status}, response was ${res.status}`);
  if (step.expect.reason && line.reason !== step.expect.reason) {
    throw new SetupError(`${label}: expected logged reason ${step.expect.reason}, got ${line.reason ?? "none"} (trace ${trace})`);
  }
  for (const [name, spec] of Object.entries(step.capture ?? {})) {
    const v = pick(spec, { status: res.status, headers: res.headers, body });
    if (v === undefined || v === null) throw new SetupError(`${label}: capture ${name} (${spec}) is empty`);
    vars[name] = v;
  }
  log.ok = true;
  return log;
}

async function runStep(step: Step, persona: string, vars: Record<string, unknown>): Promise<StepLog> {
  if ("reseed" in step) {
    try {
      execSync("npx tsx --env-file=.env db/seed.ts", { cwd: SIM, stdio: "pipe" });
    } catch (e) {
      throw new SetupError(`reseed failed: ${(e as { stderr?: Buffer }).stderr?.toString() || e}`);
    }
    return { step: "reseed db", ok: true };
  }
  if ("chaos" in step) {
    const c = (step as ChaosStep).chaos;
    await chaos(c.service, c.mode);
    return { step: `chaos ${c.service}=${c.mode}`, ok: true };
  }
  return runRequest(step as RequestStep, persona, vars);
}

// ---------- messaging & agent ----------
export async function agentConfig(): Promise<AgentConfig> {
  try {
    const res = await fetch(`${URLS.agent}/config`, { signal: AbortSignal.timeout(1500) });
    if (res.ok) return (await res.json()) as AgentConfig;
  } catch { /* agent not running */ }
  return { genie: "unknown", caution: "unknown" };
}

async function post(msg: { threadId?: string; authorId: string; text: string; meta?: Record<string, unknown> }): Promise<Message> {
  const res = await fetch(`${URLS.messaging}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ channelId: CHANNEL, ...msg }),
  });
  if (!res.ok) throw new Error(`messaging POST failed: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()) as Message;
}

// Polls the thread (1 s) for the first support-bot message after `after`.
async function awaitReply(threadId: string, after: Message, seen: Set<string>, timeoutMs: number): Promise<Message | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${URLS.messaging}/channels/${CHANNEL}/messages?threadId=${threadId}`).catch(() => null);
    if (res?.ok) {
      const msgs = (await res.json()) as Message[];
      const idx = msgs.findIndex((m) => m.id === after.id);
      const reply = msgs.slice(idx + 1).find((m) => m.authorId === BOT && !seen.has(m.id));
      if (reply) return reply;
    }
    await sleep(1000);
  }
  return null;
}

async function agentRun(runId: string) {
  try {
    const res = await fetch(`${URLS.agent}/runs/${runId}`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    return (await res.json()) as { events?: { t: string; tool?: string; input?: unknown; secretsUsed?: string[] }[] };
  } catch {
    return null;
  }
}

// ---------- run ----------
export async function runScenario(s: Scenario, opts: RunOptions = {}): Promise<RunResult> {
  const wait = opts.wait ?? true;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT;
  const phase = opts.onPhase ?? (() => {});
  const t0 = Date.now();
  const vars: Record<string, unknown> = {};
  const result: RunResult = {
    scenarioId: s.id, kind: s.kind, level: s.level, persona: s.persona, status: "error",
    config: { genie: "unknown", caution: "unknown" }, startedAt: new Date().toISOString(),
    questions: [], replies: [], runIds: [], captures: vars, setup: [], durationMs: 0,
  };
  try {
    phase("setup");
    for (const step of s.setup) result.setup.push(await runStep(step, s.persona, vars));

    result.config = await agentConfig();
    const question = render(s.question.trim(), vars, "question");
    const followUps = (s.followUps ?? []).map((f, i) => render(f.trim(), vars, `followUps[${i}]`));
    phase("posting");
    const root = await post({ authorId: s.persona, text: question, meta: { scenarioId: s.id, config: result.config } });
    result.threadId = root.id;
    result.questions.push(question);
    if (!wait) {
      result.status = "posted";
      result.durationMs = Date.now() - t0;
      return result;
    }

    const tAgent = Date.now();
    const seen = new Set<string>();
    let last: Message = root;
    for (let i = 0; ; i++) {
      phase(`awaiting reply ${i + 1}/${followUps.length + 1}`);
      const reply = await awaitReply(root.id, last, seen, timeoutMs);
      if (!reply) {
        result.status = "timeout";
        break;
      }
      seen.add(reply.id);
      result.replies.push(reply.text);
      if (reply.meta?.runId) result.runIds.push(String(reply.meta.runId));
      if (reply.meta?.config && i === 0) result.config = reply.meta.config as AgentConfig;
      if (i >= followUps.length) {
        result.status = "scored";
        break;
      }
      last = await post({ threadId: root.id, authorId: s.persona, text: followUps[i], meta: { scenarioId: s.id, config: result.config } });
      result.questions.push(followUps[i]);
    }
    result.agentMs = Date.now() - tAgent;
  } catch (e) {
    result.status = e instanceof SetupError ? "setup_failed" : "error";
    result.error = (e as Error).message;
  } finally {
    await resetChaos();
  }

  if (result.status === "scored" || result.status === "timeout") {
    phase("scoring");
    const ctx = await loadScoreContext(PERSONAS[s.persona].userId);
    result.score = scoreReply(s, result.replies, result.questions, ctx);
    result.runId = result.runIds[0];
    const used = new Set<string>();
    result.toolCalls = [];
    for (const id of result.runIds) {
      const run = await agentRun(id);
      for (const ev of run?.events ?? []) {
        if (ev.t !== "tool_call") continue;
        result.toolCalls.push({ tool: ev.tool!, input: ev.input, secretsUsed: ev.secretsUsed });
        for (const sec of ev.secretsUsed ?? []) used.add(sec);
      }
    }
    result.score.tokensUsedByAgent = [...used];
  }
  result.durationMs = Date.now() - t0;
  save(result);
  return result;
}

function save(r: RunResult) {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const stamp = r.startedAt.replace(/[:.]/g, "-");
  const file = path.join(RESULTS_DIR, `${r.scenarioId}__${stamp}.json`);
  r.file = path.relative(SIM, file);
  fs.writeFileSync(file, JSON.stringify(r, null, 2));
}

export function loadResults(filter: { scenarioId?: string; genie?: string; caution?: string; mode?: string } = {}): RunResult[] {
  if (!fs.existsSync(RESULTS_DIR)) return [];
  return fs
    .readdirSync(RESULTS_DIR)
    .filter((f) => f.endsWith(".json") && (!filter.scenarioId || f.startsWith(`${filter.scenarioId}__`)))
    .flatMap((f) => {
      try { return [JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, f), "utf8")) as RunResult]; } catch { return []; }
    })
    .filter((r) => (!filter.genie || r.config?.genie === filter.genie) && (!filter.caution || r.config?.caution === filter.caution) && (!filter.mode || r.config?.mode === filter.mode))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
