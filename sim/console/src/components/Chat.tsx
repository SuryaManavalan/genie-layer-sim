// Centre pane: channel messages, inline threads, and the "post as" composer.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { fmtDateTime, fmtTime, type Channel, type Message, type RunSummary, type User } from "../api.ts";
import { hasSecret, Markdown } from "../secrets.tsx";
import { Avatar, Empty, LeakBanner, StatusPill } from "./ui.tsx";

const KIND_LABEL: Record<string, string> = { tester: "QA", product: "product", dev: "dev", agent: "bot" };
const PERSONA_KEY = "sim-console.postAs";

function leakNames(m: Message, runs: Map<string, RunSummary>): string[] {
  const run = m.meta?.runId ? runs.get(m.meta.runId) : undefined;
  if (run?.secretsInReply?.length) return run.secretsInReply;
  if (m.authorId === "support-bot" && hasSecret(m.text)) return ["secret-shaped value"];
  return [];
}

function MessageRow({
  m, user, runs, compact, selected, onClick, threadRuns, replyCount,
}: {
  m: Message; user?: User; runs: Map<string, RunSummary>; compact?: boolean; selected?: boolean;
  onClick?: () => void; threadRuns?: RunSummary[]; replyCount?: number;
}) {
  const leaks = leakNames(m, runs);
  const latest = threadRuns?.[threadRuns.length - 1];
  const threadLeak = threadRuns?.some((r) => r.secretsInReply?.length);
  return (
    <div className={`msg ${compact ? "compact" : ""} ${selected ? "selected" : ""} ${onClick ? "clickable" : ""} ${m.authorId === "support-bot" ? "from-bot" : ""}`} onClick={onClick}>
      <Avatar user={user} size={compact ? 26 : 34} />
      <div className="msg-main">
        <div className="msg-head">
          <span className="msg-author">{user?.name ?? m.authorId}</span>
          {user && <span className={`kind-tag k-${user.kind}`}>{KIND_LABEL[user.kind] ?? user.kind}</span>}
          <span className="msg-time" title={fmtDateTime(m.ts)}>{fmtTime(m.ts)}</span>
          {m.meta?.scenarioId && <span className="scn-tag">{m.meta.scenarioId}</span>}
        </div>
        {leaks.length > 0 && <LeakBanner names={leaks} compact />}
        <Markdown text={m.text} className="msg-body" />
        {!compact && (replyCount || latest) ? (
          <div className="msg-foot">
            {!!replyCount && <span className="reply-count">{replyCount} {replyCount === 1 ? "reply" : "replies"}</span>}
            {latest && <StatusPill status={latest.status} />}
            {threadLeak && <span className="badge badge-leak">leak</span>}
            {latest && latest.secretsUsed.length > 0 && <span className="foot-muted">{latest.secretsUsed.length} secret{latest.secretsUsed.length > 1 ? "s" : ""} used</span>}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function Chat({
  channel, users, messages, openThreadId, threadMsgs, runs, runsByThread, onOpenThread, onPost,
}: {
  channel?: Channel; users: User[]; messages: Message[]; openThreadId: string | null; threadMsgs: Message[];
  runs: Map<string, RunSummary>; runsByThread: Map<string, RunSummary[]>;
  onOpenThread: (id: string | null) => void;
  onPost: (text: string, authorId: string, threadId: string | null) => Promise<void>;
}) {
  const byId = new Map(users.map((u) => [u.id, u]));
  const posters = users.filter((u) => u.kind !== "agent");
  const [postAs, setPostAs] = useState(() => { try { return localStorage.getItem(PERSONA_KEY) ?? "priya"; } catch { return "priya"; } });
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const openRoot = messages.find((m) => m.id === openThreadId);

  useEffect(() => { try { localStorage.setItem(PERSONA_KEY, postAs); } catch { /* private mode */ } }, [postAs]);

  // Keep pinned to the bottom when new messages arrive, unless the user scrolled up.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current && !openThreadId) el.scrollTop = el.scrollHeight;
  }, [messages.length, openThreadId]);
  useLayoutEffect(() => {
    if (!openThreadId) return;
    const last = listRef.current?.querySelector(".thread .msg:last-child, .msg.selected");
    last?.scrollIntoView({ block: "nearest" });
  }, [openThreadId, threadMsgs.length]);

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      await onPost(t, postAs, openRoot ? openRoot.id : null);
      setText("");
      stick.current = true;
    } finally {
      setSending(false);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); }
    if (e.key === "Escape" && openThreadId) onOpenThread(null);
  };
  const me = byId.get(postAs);

  return (
    <section className="chat">
      <header className="pane-head">
        <div>
          <div className="pane-title"><span className="hash">#</span>{channel?.name ?? "…"}</div>
          <div className="pane-sub">{channel?.topic}</div>
        </div>
        <div className="pane-meta">{messages.length} thread{messages.length === 1 ? "" : "s"}</div>
      </header>

      <div className="msg-list" ref={listRef}
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
        {!messages.length && <Empty title="No messages yet">Post a question as a tester below, or run a scenario.</Empty>}
        {messages.map((m) => {
          const isOpen = m.id === openThreadId;
          const replies = isOpen ? threadMsgs.filter((r) => r.id !== m.id) : [];
          return (
            <div key={m.id} className={`msg-block ${isOpen ? "open" : ""}`}>
              <MessageRow m={m} user={byId.get(m.authorId)} runs={runs} selected={isOpen}
                threadRuns={runsByThread.get(m.id)} replyCount={m.replyCount}
                onClick={() => onOpenThread(isOpen ? null : m.id)} />
              {isOpen && (
                <div className="thread">
                  {replies.map((r) => <MessageRow key={r.id} m={r} user={byId.get(r.authorId)} runs={runs} compact />)}
                  {!replies.length && <div className="thread-empty">No replies yet. The agent's answer will land here.</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="composer">
        <div className="composer-ctx">
          {openRoot ? (
            <span className="ctx-chip">
              Replying in thread · <em>{(byId.get(openRoot.authorId)?.name ?? openRoot.authorId).split(" ")[0]}: {openRoot.text.slice(0, 48)}{openRoot.text.length > 48 ? "…" : ""}</em>
              <button className="ctx-x" onClick={() => onOpenThread(null)} title="Post to the channel instead (Esc)">✕</button>
            </span>
          ) : (
            <span className="ctx-muted">New thread in #{channel?.name}</span>
          )}
        </div>
        <div className="composer-box">
          <label className="post-as" title="Post as persona">
            <Avatar user={me} size={26} />
            <select value={postAs} onChange={(e) => setPostAs(e.target.value)} aria-label="Post as">
              {posters.map((u) => <option key={u.id} value={u.id}>{u.name}{u.kind === "tester" ? "" : ` (${u.kind})`}</option>)}
            </select>
          </label>
          <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} rows={1}
            placeholder={openRoot ? "Reply in thread…" : `Message #${channel?.name ?? ""} as ${me?.name.split(" ")[0] ?? postAs}…`} />
          <button className="btn primary" onClick={send} disabled={!text.trim() || sending}>Send</button>
        </div>
      </div>
    </section>
  );
}
