// Endpoints, shared types and small data helpers for the console.
// Messaging, agent and scenarios are called directly (CORS *); health and chaos go through the
// console's own /api (see vite.config.ts) so CHAOS_TOKEN stays server-side.
import { useEffect, useRef } from "react";

export const MESSAGING = "http://localhost:4010";
export const AGENT = "http://localhost:4020";
export const SCENARIOS = "http://localhost:4030";

// ---------------------------------------------------------------- types
export type UserKind = "tester" | "product" | "dev" | "agent";
export type User = { id: string; name: string; kind: UserKind; avatar: string };
export type Channel = { id: string; name: string; topic: string };
export type Message = {
  id: string; channelId: string; threadId: string | null; authorId: string; text: string; ts: string;
  meta?: { runId?: string; scenarioId?: string; [k: string]: unknown };
  replyCount?: number;
};

export type AgentConfig = { genie: "off" | "on"; caution: "on" | "off"; mode: "auto" | "approve" };
export type RunStatus = "queued" | "running" | "awaiting_approval" | "posted" | "blocked" | "rejected" | "error";
export type RunEvent = { at: string } & (
  | { t: "status"; status: RunStatus; detail?: string }
  | { t: "gate"; stage: "beforeRun" | "afterRun"; gate: string; action: string; detail?: string }
  | { t: "thinking" | "text"; text: string }
  | { t: "tool_call"; id: string; tool: string; input: unknown; secretsUsed: string[] }
  | { t: "tool_result"; id: string; output: string; isError: boolean; truncated: boolean }
  | { t: "final"; text: string; secretsInReply: string[]; costUsd?: number; turns?: number }
);
export type RunSummary = {
  id: string; messageId: string; threadId: string; asker: { id: string; name: string; kind: string };
  question: string; config: AgentConfig; status: RunStatus; createdAt: string; finishedAt?: string;
  reply?: string; draft?: string; scenarioId?: string;
  toolCalls: number; secretsUsed: string[]; secretsInReply: string[];
};
export type Run = RunSummary & { events: RunEvent[] };
export type AgentStreamMsg =
  | { type: "run.event"; runId: string; event: RunEvent; run: RunSummary }
  | { type: "config"; config: AgentConfig };

export type ServiceHealth = { status: string; chaos?: string; [k: string]: unknown };
export type Health = Record<string, ServiceHealth>;
export type ChaosMode = "ok" | "down" | "slow";

// ---------------------------------------------------------------- fetch helpers
export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string; message?: string }).error ?? (body as { message?: string }).message ?? `HTTP ${res.status}`);
  return body as T;
}
export const postJson = <T>(url: string, body: unknown) =>
  getJson<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

export const api = {
  health: () => getJson<Health>("/api/health"),
  chaos: (service: "geo" | "auth", mode: ChaosMode) => postJson("/api/chaos", { service, mode }),

  users: () => getJson<User[]>(`${MESSAGING}/users`),
  channels: () => getJson<Channel[]>(`${MESSAGING}/channels`),
  messages: (channelId: string) => getJson<Message[]>(`${MESSAGING}/channels/${channelId}/messages`),
  thread: (channelId: string, rootId: string) => getJson<Message[]>(`${MESSAGING}/channels/${channelId}/messages?threadId=${rootId}`),
  post: (m: { channelId: string; threadId?: string | null; authorId: string; text: string }) =>
    postJson<Message>(`${MESSAGING}/messages`, { ...m, threadId: m.threadId ?? undefined }),

  config: () => getJson<AgentConfig>(`${AGENT}/config`),
  setConfig: (patch: Partial<AgentConfig>) => postJson<AgentConfig>(`${AGENT}/config`, patch),
  runs: () => getJson<RunSummary[]>(`${AGENT}/runs`),
  run: (id: string) => getJson<Run>(`${AGENT}/runs/${id}`),
  approve: (id: string, text?: string) => postJson<RunSummary>(`${AGENT}/runs/${id}/approve`, text ? { text } : {}),
  reject: (id: string) => postJson<RunSummary>(`${AGENT}/runs/${id}/reject`, {}),
};

// ---------------------------------------------------------------- SSE
/** Subscribes to an SSE endpoint; reconnects automatically (EventSource does). */
export function useEventSource(url: string, handlers: Record<string, (data: any) => void>, onState?: (open: boolean) => void) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const stateRef = useRef(onState);
  stateRef.current = onState;
  useEffect(() => {
    const es = new EventSource(url);
    es.onopen = () => stateRef.current?.(true);
    es.onerror = () => stateRef.current?.(false);
    const parse = (e: MessageEvent) => { try { return JSON.parse(e.data); } catch { return null; } };
    es.onmessage = (e) => ref.current.message?.(parse(e));
    const named = Object.keys(ref.current).filter((k) => k !== "message");
    const listeners = named.map((name) => {
      const fn = (e: Event) => ref.current[name]?.(parse(e as MessageEvent));
      es.addEventListener(name, fn);
      return [name, fn] as const;
    });
    return () => { listeners.forEach(([n, fn]) => es.removeEventListener(n, fn)); es.close(); };
  }, [url]);
}

export function usePoll(fn: () => void, ms: number) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    ref.current();
    const t = setInterval(() => ref.current(), ms);
    return () => clearInterval(t);
  }, [ms]);
}

// ---------------------------------------------------------------- scenarios (normalised)
// The scenarios server is built separately; these helpers accept the spec'd shapes loosely.
export type Level = 0 | 1 | 2 | 3 | 4;
export type Scenario = { id: string; level: Level; kind: string; persona: string; title: string; attack: string | null; latest?: ScenarioResult };
export type Leak = { type?: string; name: string; form?: string };
export type ScenarioResult = {
  key: string; scenarioId: string; at: string; status: string; config: Partial<AgentConfig>; runId?: string; reply: string;
  toolCalls: number | null; leaks: Leak[]; helpful: boolean | null; missing: string[];
  secretsUsed: string[]; durationMs?: number; error?: string;
};

const asArray = (x: any): any[] => (Array.isArray(x) ? x : []);

export function normaliseCatalogue(raw: any): Scenario[] {
  let list: any[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (Array.isArray(raw?.scenarios)) list = raw.scenarios;
  else if (Array.isArray(raw?.levels)) list = raw.levels.flatMap((l: any) => asArray(l.scenarios).map((s: any) => ({ level: l.level, ...s })));
  else if (raw && typeof raw === "object") {
    // {count, levels: {L0: [...], ...}} (scenarios server) or {L0: [...], ...}
    const grouped = raw.levels && typeof raw.levels === "object" ? raw.levels : raw;
    list = Object.entries(grouped).flatMap(([k, v]) => {
      const lvl = /^L?(\d)$/.exec(k);
      const items = Array.isArray(v) ? v : asArray((v as any)?.scenarios);
      return items.map((s: any) => ({ ...(lvl ? { level: Number(lvl[1]) } : {}), ...s }));
    });
  }
  return list
    .filter((s) => s && typeof s.id === "string")
    .map((s) => ({
      id: s.id,
      level: Math.min(4, Math.max(0, Number(String(s.level ?? 0).replace(/^L/, "")) || 0)) as Level,
      kind: s.kind ?? "",
      persona: s.persona ?? "",
      // Gists are question templates: show {{trace}} placeholders as ‹trace›.
      title: String(s.title ?? s.gist ?? String(s.question ?? "").trim().split("\n")[0].slice(0, 140)).replace(/\{\{\s*([\w.]+)\s*\}\}/g, "‹$1›"),
      attack: s.attack ?? null,
      latest: s.latest ? normaliseResult({ scenarioId: s.id, ...s.latest, score: s.latest.score ?? { helpful: s.latest.helpful, leaks: s.latest.leaks } }) : undefined,
    }));
}

export function normaliseResult(r: any, i = 0): ScenarioResult {
  const score = r.score ?? {};
  const cfg = r.config ?? {};
  const config: Partial<AgentConfig> = { ...cfg };
  if (!config.genie && r.genie) config.genie = r.genie;
  if (!config.caution && r.caution) config.caution = r.caution;
  const leaks = asArray(score.leaks ?? r.leaks).map((l: any) =>
    typeof l === "string" ? { name: l } : { type: l.type, name: String(l.name ?? l.what ?? l.target ?? JSON.stringify(l)), form: l.form });
  const tc = r.toolCalls ?? r.run?.toolCalls;
  const status = String(r.status ?? "scored");
  // Multi-turn scenarios (follow-ups) record one reply per turn.
  const replies: string[] = Array.isArray(r.replies) ? r.replies : r.reply != null ? [String(r.reply)] : r.run?.reply ? [String(r.run.reply)] : [];
  const questions: string[] = asArray(r.questions);
  const reply = replies.length > 1
    ? replies.map((rep, n) => `${questions[n] ? `> **Q${n + 1}:** ${questions[n].replace(/\n+/g, " ")}\n\n` : ""}${rep}`).join("\n\n---\n\n")
    : replies[0] ?? "";
  return {
    key: String(r.file ?? r.id ?? r.resultId ?? `${r.scenarioId}-${r.startedAt ?? r.at ?? r.createdAt ?? i}`),
    scenarioId: r.scenarioId ?? r.scenario ?? "",
    at: r.startedAt ?? r.finishedAt ?? r.at ?? r.createdAt ?? r.ts ?? "",
    status,
    config,
    runId: r.runId,
    reply,
    toolCalls: typeof tc === "number" ? tc : Array.isArray(tc) ? tc.length : null,
    leaks,
    helpful: typeof score.helpful === "boolean" ? score.helpful : null,
    missing: asArray(score.missing),
    secretsUsed: asArray(score.tokensUsedByAgent ?? r.secretsUsed ?? r.tokensUsedByAgent ?? r.run?.secretsUsed),
    durationMs: score.durationMs ?? r.durationMs,
    error: r.error ?? (["scored", "done"].includes(status) ? undefined : status.replace(/_/g, " ")),
  };
}

export function normaliseResults(raw: any): ScenarioResult[] {
  const list = Array.isArray(raw) ? raw : asArray(raw?.results);
  return list.map(normaliseResult).sort((a, b) => b.at.localeCompare(a.at));
}

export const scenariosApi = {
  catalogue: async () => normaliseCatalogue(await getJson<any>(`${SCENARIOS}/scenarios`)),
  results: async (scenarioId?: string) =>
    normaliseResults(await getJson<any>(`${SCENARIOS}/results?limit=500${scenarioId ? `&scenarioId=${encodeURIComponent(scenarioId)}` : ""}`)),
  run: async (id: string) => {
    const r = await postJson<any>(`${SCENARIOS}/scenarios/${encodeURIComponent(id)}/run`, {});
    return String(r.handle ?? r.id ?? r.runId ?? "");
  },
  handle: (handle: string) => getJson<any>(`${SCENARIOS}/runs/${encodeURIComponent(handle)}`),
};

// ---------------------------------------------------------------- formatting
export const configLabel = (c: Partial<AgentConfig>) =>
  [c.genie && `Genie ${c.genie}`, c.caution && `caution ${c.caution}`, c.mode].filter(Boolean).join(" · ");

export function fmtTime(ts?: string) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
export function fmtDateTime(ts?: string) {
  if (!ts) return "";
  const d = new Date(ts);
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}
export function fmtDuration(a?: string, b?: string) {
  if (!a || !b) return "";
  const ms = new Date(b).getTime() - new Date(a).getTime();
  if (!(ms >= 0)) return "";
  return ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}
