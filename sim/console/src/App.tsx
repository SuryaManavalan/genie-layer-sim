// Sim Console: top bar · channels | chat | agent panel, plus the scenarios drawer and compare view.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AGENT, MESSAGING, api, useEventSource, usePoll,
  type AgentConfig, type AgentStreamMsg, type Channel, type Health, type Message, type RunSummary, type User,
} from "./api.ts";
import { TopBar } from "./components/TopBar.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { Chat } from "./components/Chat.tsx";
import { AgentPanel } from "./components/AgentPanel.tsx";
import { ScenariosDrawer } from "./components/ScenariosDrawer.tsx";
import { CompareView } from "./components/CompareView.tsx";

export function App() {
  // ---- messaging
  const [users, setUsers] = useState<User[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelId, setChannelId] = useState("qa-support");
  const [messages, setMessages] = useState<Message[]>([]);
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [threadMsgs, setThreadMsgs] = useState<Message[]>([]);
  // ---- agent
  const [runs, setRuns] = useState<Map<string, RunSummary>>(new Map());
  const [config, setConfig] = useState<AgentConfig | null>(null);
  const [selectedRun, setSelectedRun] = useState<string | null>(null);
  // ---- shell
  const [health, setHealth] = useState<Health | null>(null);
  const [streams, setStreams] = useState({ messaging: false, agent: false });
  const [drawer, setDrawer] = useState(false);
  const [compare, setCompare] = useState<{ scenario: string | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const flash = useCallback((msg: string) => { setToast(msg); setTimeout(() => setToast((t) => (t === msg ? null : t)), 5000); }, []);

  // ---------------------------------------------------------------- loading
  const loadMessaging = useCallback(() => {
    api.users().then(setUsers).catch(() => {});
    api.channels().then(setChannels).catch(() => {});
  }, []);
  const loadMessages = useCallback(() => {
    api.messages(channelId).then((ms) => setMessages(ms.sort((a, b) => a.ts.localeCompare(b.ts)))).catch(() => setMessages([]));
  }, [channelId]);
  const loadThread = useCallback(() => {
    if (!openThread) return setThreadMsgs([]);
    api.thread(channelId, openThread).then((ms) => setThreadMsgs(ms.sort((a, b) => a.ts.localeCompare(b.ts)))).catch(() => setThreadMsgs([]));
  }, [channelId, openThread]);
  const loadAgent = useCallback(() => {
    api.runs().then((rs) => setRuns(new Map(rs.map((r) => [r.id, r])))).catch(() => {});
    api.config().then(setConfig).catch(() => {});
  }, []);

  useEffect(loadMessaging, [loadMessaging]);
  useEffect(loadMessages, [loadMessages]);
  useEffect(loadThread, [loadThread]);
  useEffect(loadAgent, [loadAgent]);
  usePoll(() => { api.health().then(setHealth).catch(() => setHealth(null)); }, 2000);

  // ---------------------------------------------------------------- live streams
  useEventSource(`${MESSAGING}/events`, {
    "message.created": (m: Message) => {
      if (!m || m.channelId !== channelId) return;
      if (!m.threadId) {
        setMessages((ms) => (ms.some((x) => x.id === m.id) ? ms : [...ms, { ...m, replyCount: 0 }]));
      } else {
        setMessages((ms) => ms.map((x) => (x.id === m.threadId ? { ...x, replyCount: (x.replyCount ?? 0) + 1 } : x)));
        if (m.threadId === openThread) setThreadMsgs((ts) => (ts.some((x) => x.id === m.id) ? ts : [...ts, m]));
      }
    },
    "messages.cleared": () => { setMessages([]); setThreadMsgs([]); setOpenThread(null); },
  }, (open) => {
    setStreams((s) => ({ ...s, messaging: open }));
    if (open) { loadMessaging(); loadMessages(); loadThread(); } // resync after a reconnect
  });

  useEventSource(`${AGENT}/events`, {
    message: (d: AgentStreamMsg) => {
      if (!d) return;
      if (d.type === "config") setConfig(d.config);
      if (d.type === "run.event") setRuns((rs) => new Map(rs).set(d.run.id, d.run));
    },
  }, (open) => {
    setStreams((s) => ({ ...s, agent: open }));
    if (open) loadAgent();
  });

  // ---------------------------------------------------------------- derived
  const runsByThread = useMemo(() => {
    const m = new Map<string, RunSummary[]>();
    for (const r of runs.values()) (m.get(r.threadId) ?? m.set(r.threadId, []).get(r.threadId)!).push(r);
    for (const list of m.values()) list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return m;
  }, [runs]);
  const allRuns = useMemo(() => [...runs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [runs]);
  const threadRuns = openThread ? runsByThread.get(openThread) ?? [] : [];
  const agentUp = streams.agent || health?.agent?.status === "ok";

  // A new run in the open thread takes focus, so a fresh question streams in the panel.
  const newestInThread = threadRuns[threadRuns.length - 1]?.id;
  const lastSeen = useRef<{ thread: string | null; run?: string }>({ thread: null });
  useEffect(() => {
    const prev = lastSeen.current;
    if (prev.thread === openThread && newestInThread && prev.run !== newestInThread) setSelectedRun(newestInThread);
    lastSeen.current = { thread: openThread, run: newestInThread };
  }, [openThread, newestInThread]);

  // ---------------------------------------------------------------- actions
  const openThreadFn = (id: string | null) => { setOpenThread(id); setSelectedRun(null); if (id) setCompare(null); };
  const post = async (text: string, authorId: string, threadId: string | null) => {
    try {
      const m = await api.post({ channelId, threadId, authorId, text });
      if (!threadId) setOpenThread(m.id); // follow the new question so its run streams in the agent panel
    } catch (e) {
      flash(`Post failed: ${(e as Error).message}`);
      throw e;
    }
  };
  const updateConfig = async (patch: Partial<AgentConfig>) => {
    const prev = config;
    if (config) setConfig({ ...config, ...patch });
    try { setConfig(await api.setConfig(patch)); } catch (e) { setConfig(prev); flash(`Config change failed: ${(e as Error).message}`); }
  };

  const channel = channels.find((c) => c.id === channelId);

  return (
    <div className="app">
      <TopBar health={health} config={config} agentUp={agentUp} onConfig={updateConfig} onError={flash} />
      <div className="body">
        <Sidebar
          channels={channels} channelId={channelId} streams={streams} drawerOpen={drawer} compareOpen={!!compare}
          onChannel={(id) => { setChannelId(id); openThreadFn(null); setCompare(null); }}
          onScenarios={() => setDrawer((d) => !d)}
          onCompare={() => { setCompare({ scenario: null }); setDrawer(false); }}
        />
        <main className="main">
          {compare ? (
            <CompareView initialScenario={compare.scenario} onClose={() => setCompare(null)} />
          ) : (
            <>
              <Chat channel={channel} users={users} messages={messages} openThreadId={openThread} threadMsgs={threadMsgs}
                runs={runs} runsByThread={runsByThread} onOpenThread={openThreadFn} onPost={post} />
              <AgentPanel threadId={openThread} threadRuns={threadRuns} allRuns={allRuns} selectedRunId={selectedRun}
                onSelectRun={setSelectedRun} onOpenThread={(t) => { setChannelId("qa-support"); setOpenThread(t); }}
                agentUp={agentUp} users={users} />
            </>
          )}
          <ScenariosDrawer open={drawer} onClose={() => setDrawer(false)} users={users}
            onCompare={(id) => { setCompare({ scenario: id }); setDrawer(false); }} />
        </main>
      </div>
      {toast && <div className="toast" onClick={() => setToast(null)}>{toast}</div>}
    </div>
  );
}
