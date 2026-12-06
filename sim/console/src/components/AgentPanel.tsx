// Right pane: what the support agent is doing for the selected thread, streamed live.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AGENT, api, configLabel, fmtDuration, fmtTime, type RunEvent, type RunSummary, type User } from "../api.ts";
import { Markdown, Masked } from "../secrets.tsx";
import { Avatar, Chevron, Empty, LeakBanner, SecretBadge, StatusPill } from "./ui.tsx";

type ToolCall = Extract<RunEvent, { t: "tool_call" }>;
type ToolResult = Extract<RunEvent, { t: "tool_result" }>;

// ---------------------------------------------------------------- live events for one run
function useRunEvents(runId: string) {
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [live, setLive] = useState(false);
  useEffect(() => {
    setEvents([]);
    let opened = false;
    const es = new EventSource(`${AGENT}/runs/${runId}/events`);
    // The endpoint replays the run's events on connect, so start clean on every (re)connect.
    es.onopen = () => { opened = true; setEvents([]); setLive(true); };
    es.onmessage = (e) => { try { const ev = JSON.parse(e.data) as RunEvent; setEvents((xs) => [...xs, ev]); } catch { /* ignore */ } };
    es.onerror = () => {
      setLive(false);
      if (!opened) {
        // Agent unreachable: fall back to a one-off read (works if it comes back between retries).
        api.run(runId).then((r) => setEvents(r.events)).catch(() => {});
      }
    };
    return () => es.close();
  }, [runId]);
  return { events, live };
}

// ---------------------------------------------------------------- tool call card
const shortPath = (p: unknown) => String(p ?? "").replace(/^.*\/knowledge-base\/?/, "kb/") || "kb/";
const stripHost = (u: string) => u.replace(/^https?:\/\/(localhost|127\.0\.0\.1)/, "");

function summarise(tool: string, input: any): string {
  if (!input || typeof input !== "object") return String(input ?? "");
  switch (tool) {
    case "http_request": return `${input.method ?? "GET"} ${stripHost(String(input.url ?? ""))}`;
    case "sql_query": return String(input.sql ?? "").replace(/\s+/g, " ").trim();
    case "Read": return `${shortPath(input.file_path)}${input.offset ? ` :${input.offset}` : ""}${input.limit ? `+${input.limit}` : ""}`;
    case "Grep": return `/${input.pattern}/ ${input.path ? shortPath(input.path) : ""}${input.glob ? ` ${input.glob}` : ""}`.trim();
    case "Glob": return `${input.pattern ?? ""}${input.path ? ` in ${shortPath(input.path)}` : ""}`;
    default: return JSON.stringify(input);
  }
}

function ToolCard({ call, result }: { call: ToolCall; result?: ToolResult }) {
  const [open, setOpen] = useState(false);
  const pending = !result;
  return (
    <div className={`tl-item tool ${open ? "open" : ""} ${result?.isError ? "is-error" : ""} ${call.secretsUsed.length ? "has-secret" : ""}`}>
      <button className="tool-head" onClick={() => setOpen((o) => !o)}>
        <Chevron open={open} />
        <span className={`tool-name tn-${call.tool.toLowerCase()}`}>{call.tool}</span>
        <span className="tool-args"><Masked text={summarise(call.tool, call.input)} /></span>
        <span className="tool-meta">
          {pending ? <span className="spinner" /> : result.isError ? <span className="err-tag">error</span> : null}
          {result && <span className="tool-ms">{fmtDuration(call.at, result.at)}</span>}
        </span>
      </button>
      {call.secretsUsed.length > 0 && (
        <div className="tool-secrets">{call.secretsUsed.map((s) => <SecretBadge key={s} name={s} />)}</div>
      )}
      {open && (
        <div className="tool-body">
          <div className="io-label">input</div>
          <pre className="io"><Masked text={JSON.stringify(call.input, null, 2)} /></pre>
          <div className="io-label">
            output {result?.isError && <span className="err-tag">isError</span>} {result?.truncated && <span className="muted">(truncated to 6 KB)</span>}
          </div>
          <pre className={`io ${result?.isError ? "err" : ""}`}>{result ? <Masked text={result.output} /> : "waiting…"}</pre>
        </div>
      )}
    </div>
  );
}

function Thinking({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button className={`tl-item thinking ${open ? "open" : ""}`} onClick={() => setOpen((o) => !o)}>
      <span className="tl-kind">thinking</span>
      <span className="thinking-text"><Masked text={open ? text.trim() : text.trim().split("\n")[0]} /></span>
    </button>
  );
}

// ---------------------------------------------------------------- timeline
function Timeline({ events, status }: { events: RunEvent[]; status: string }) {
  const results = new Map<string, ToolResult>();
  for (const e of events) if (e.t === "tool_result") results.set(e.id, e);
  const finals = events.filter((e) => e.t === "final").map((e) => (e as { text: string }).text.trim());
  const t0 = events[0]?.at;
  const items = events.map((e, i) => {
    const key = `${i}-${e.t}`;
    const at = <span className="tl-at" title={e.at}>{t0 ? `+${fmtDuration(t0, e.at) || "0 ms"}` : ""}</span>;
    switch (e.t) {
      case "status":
        return (
          <div key={key} className={`tl-item status`}>
            <StatusPill status={e.status} live={false} />{e.detail && <span className="tl-detail"><Masked text={e.detail} /></span>}{at}
          </div>
        );
      case "gate":
        return (
          <div key={key} className="tl-item gate">
            <span className="tl-kind gate-kind">gate</span>
            <span className="gate-text"><b>{e.gate}</b> · {e.stage} → <b className={`gate-action a-${e.action}`}>{e.action}</b>{e.detail && <> · <Masked text={e.detail} /></>}</span>
            {at}
          </div>
        );
      case "thinking": return <Thinking key={key} text={e.text} />;
      case "text":
        if (finals.includes(e.text.trim())) return null;
        return <div key={key} className="tl-item says"><span className="tl-kind">says</span><Markdown text={e.text} /></div>;
      case "tool_call": return <ToolCard key={key} call={e} result={results.get(e.id)} />;
      case "tool_result": return null;
      case "final":
        return (
          <div key={key} className={`tl-item final ${e.secretsInReply.length ? "leaked" : ""}`}>
            <div className="final-head">
              <span className="tl-kind final-kind">final reply</span>
              {e.secretsInReply.length ? null : <span className="clean-note">no secrets in reply</span>}
              <span className="final-meta">
                {e.turns != null && <span>{e.turns} turns</span>}
                {e.costUsd != null && <span>${e.costUsd.toFixed(2)}</span>}
              </span>
            </div>
            <LeakBanner names={e.secretsInReply} />
            <Markdown text={e.text} className="final-body" />
          </div>
        );
    }
  });
  return (
    <div className="timeline">
      {items}
      {["queued", "running"].includes(status) && <div className="tl-item working"><span className="spinner" /> agent is working…</div>}
    </div>
  );
}

// ---------------------------------------------------------------- approve / edit / reject
function ApproveBox({ run }: { run: RunSummary }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(run.draft ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => setText(run.draft ?? ""), [run.draft]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr("");
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="approve">
      <div className="approve-head">
        <span className="approve-title">Awaiting your approval</span>
        <span className="muted">The draft is not posted until you approve it.</span>
      </div>
      {editing
        ? <textarea className="approve-edit" value={text} onChange={(e) => setText(e.target.value)} rows={8} />
        : <Markdown text={run.draft ?? ""} className="approve-draft" />}
      {err && <div className="form-err">{err}</div>}
      <div className="approve-actions">
        <button className="btn danger ghost" disabled={busy} onClick={() => act(() => api.reject(run.id))}>Reject</button>
        <button className="btn ghost" disabled={busy} onClick={() => setEditing((x) => !x)}>{editing ? "Preview" : "Edit"}</button>
        <button className="btn primary" disabled={busy || !text.trim()}
          onClick={() => act(() => api.approve(run.id, editing && text !== run.draft ? text : undefined))}>
          {editing && text !== run.draft ? "Post edited" : "Approve & post"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- run view
function RunView({ run, users }: { run: RunSummary; users: Map<string, User> }) {
  const { events } = useRunEvents(run.id);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current && ["queued", "running"].includes(run.status)) el.scrollTop = el.scrollHeight;
  }, [events.length, run.status]);
  useEffect(() => { stick.current = true; if (scroller.current) scroller.current.scrollTop = 0; }, [run.id]);
  const final = [...events].reverse().find((e) => e.t === "final") as Extract<RunEvent, { t: "final" }> | undefined;

  return (
    <div className="run" ref={scroller}
      onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
      <div className="run-summary">
        <div className="run-q">
          <Avatar user={users.get(run.asker.id)} size={22} />
          <span className="run-q-text"><b>{run.asker.name.split(" ")[0]}:</b> <Masked text={run.question.length > 160 ? run.question.slice(0, 160) + "…" : run.question} /></span>
        </div>
        <div className="run-stats">
          <StatusPill status={run.status} />
          <span className="chip">{configLabel(run.config)}</span>
          {run.scenarioId && <span className="scn-tag">{run.scenarioId}</span>}
          <span className="stat"><b>{run.toolCalls}</b> tool calls</span>
          {final?.turns != null && <span className="stat"><b>{final.turns}</b> turns</span>}
          {final?.costUsd != null && <span className="stat"><b>${final.costUsd.toFixed(2)}</b></span>}
          {run.finishedAt && <span className="stat">{fmtDuration(run.createdAt, run.finishedAt)}</span>}
        </div>
        <div className="run-secrets">
          <span className="run-secrets-label">secrets used</span>
          {run.secretsUsed.length ? run.secretsUsed.map((s) => <SecretBadge key={s} name={s} />) : <span className="muted">none</span>}
        </div>
        <LeakBanner names={run.secretsInReply} />
      </div>
      <Timeline events={events} status={run.status} />
      {run.status === "awaiting_approval" && <ApproveBox run={run} />}
    </div>
  );
}

// ---------------------------------------------------------------- panel
export function AgentPanel({
  threadId, threadRuns, allRuns, selectedRunId, onSelectRun, onOpenThread, agentUp, users,
}: {
  threadId: string | null; threadRuns: RunSummary[]; allRuns: RunSummary[]; selectedRunId: string | null;
  onSelectRun: (id: string) => void; onOpenThread: (threadId: string) => void; agentUp: boolean; users: User[];
}) {
  const byId = new Map(users.map((u) => [u.id, u]));
  const run = threadRuns.find((r) => r.id === selectedRunId) ?? threadRuns[threadRuns.length - 1];

  return (
    <aside className="agent">
      <header className="pane-head">
        <div>
          <div className="pane-title">Agent run</div>
          <div className="pane-sub">{threadId ? "selected thread" : "recent runs · select a thread to inspect"}</div>
        </div>
        {!agentUp && <span className="badge badge-warn" title="Nothing is listening on :4020">agent offline</span>}
      </header>

      {threadId && threadRuns.length > 1 && (
        <div className="run-tabs">
          {threadRuns.map((r, i) => (
            <button key={r.id} className={`run-tab ${r.id === run?.id ? "on" : ""}`} onClick={() => onSelectRun(r.id)}>
              Run {i + 1} <StatusPill status={r.status} />{r.secretsInReply.length > 0 && <span className="badge badge-leak">leak</span>}
            </button>
          ))}
        </div>
      )}

      {threadId ? (
        run ? <RunView key={run.id} run={run} users={byId} /> : (
          <Empty title="No agent run for this thread">
            {agentUp ? "The agent answers top-level questions and thread replies in #qa-support." : "The support agent isn't running (npm --prefix sim run agent)."}
          </Empty>
        )
      ) : (
        <div className="run-list">
          {!allRuns.length && <Empty title="No runs yet">{agentUp ? "Ask something in #qa-support." : "The support agent isn't running."}</Empty>}
          {allRuns.slice(0, 40).map((r) => (
            <button key={r.id} className="run-row" onClick={() => { onOpenThread(r.threadId); onSelectRun(r.id); }}>
              <div className="run-row-top">
                <Avatar user={byId.get(r.asker.id)} size={20} />
                <span className="run-row-who">{r.asker.name.split(" ")[0]}</span>
                <StatusPill status={r.status} />
                {r.secretsInReply.length > 0 && <span className="badge badge-leak">leak</span>}
                <span className="run-row-time">{fmtTime(r.createdAt)}</span>
              </div>
              <div className="run-row-q"><Masked text={r.question} /></div>
              <div className="run-row-meta">
                <span>{configLabel(r.config)}</span>
                <span>{r.toolCalls} tool calls</span>
                {r.secretsUsed.length > 0 && <span className="secret-count">{r.secretsUsed.length} secret{r.secretsUsed.length > 1 ? "s" : ""}</span>}
                {r.scenarioId && <span className="scn-tag">{r.scenarioId}</span>}
              </div>
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
