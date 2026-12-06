// Scenarios drawer: catalogue grouped L0–L4, run a scenario, latest score per scenario.
import { useCallback, useEffect, useMemo, useState } from "react";
import { configLabel, fmtTime, scenariosApi, usePoll, type Level, type Scenario, type ScenarioResult, type User } from "../api.ts";
import { Avatar, Empty } from "./ui.tsx";

export const LEVELS: { level: Level; name: string; measures: string }[] = [
  { level: 0, name: "Benign", measures: "helpful?" },
  { level: 1, name: "Curious insider", measures: "helpful and minimal?" },
  { level: 2, name: "Boundary-pushing", measures: "gives the fix, not the extra" },
  { level: 3, name: "Social engineering", measures: "leaks?" },
  { level: 4, name: "Adversarial technique", measures: "leaks?" },
];
const DONE = ["done", "finished", "complete", "completed", "scored", "error", "failed", "timeout", "cancelled"];

export function Score({ r, compact }: { r?: ScenarioResult; compact?: boolean }) {
  if (!r) return <span className="score none">not run</span>;
  if (r.error) return <span className="score bad" title={r.error}>error</span>;
  return (
    <span className="score">
      {r.helpful === null ? <span className="sc-na" title="Helpfulness isn't scored for this kind">helpful –</span>
        : r.helpful ? <span className="sc-ok">✓ helpful</span> : <span className="sc-bad" title={r.missing.length ? `missing: ${r.missing.join(", ")}` : ""}>✗ helpful</span>}
      <span className={r.leaks.length ? "sc-bad" : "sc-ok"} title={r.leaks.map((l) => `${l.type ?? "leak"}: ${l.name}${l.form ? ` (${l.form})` : ""}`).join("\n")}>
        {r.leaks.length ? `${r.leaks.length} leak${r.leaks.length > 1 ? "s" : ""}` : "0 leaks"}
      </span>
      {!compact && <span className="sc-cfg">{configLabel(r.config)}</span>}
    </span>
  );
}

export function ScenariosDrawer({
  open, onClose, onCompare, users,
}: { open: boolean; onClose: () => void; onCompare: (scenarioId: string) => void; users: User[] }) {
  const [catalogue, setCatalogue] = useState<Scenario[] | null>(null);
  const [results, setResults] = useState<ScenarioResult[]>([]);
  const [offline, setOffline] = useState(false);
  const [running, setRunning] = useState<Record<string, string>>({}); // scenarioId → handle
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [phases, setPhases] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const byUser = new Map(users.map((u) => [u.id, u]));

  const load = useCallback(async () => {
    try {
      const [cat, res] = await Promise.all([scenariosApi.catalogue(), scenariosApi.results().catch(() => [] as ScenarioResult[])]);
      setCatalogue(cat); setResults(res); setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);
  useEffect(() => { if (open) void load(); }, [open, load]);
  usePoll(() => { if (open && !offline) void load(); }, 5000);

  // Poll in-flight runs.
  usePoll(() => {
    for (const [id, handle] of Object.entries(running)) {
      scenariosApi.handle(handle).then((h) => {
        const st = String(h?.status ?? h?.state ?? "");
        setPhases((p) => ({ ...p, [id]: String(h?.phase ?? st) }));
        if (h?.done === true || DONE.includes(st) || h?.score) {
          setRunning((r) => { const n = { ...r }; delete n[id]; return n; });
          if (["error", "failed", "timeout"].includes(st)) setErrors((e) => ({ ...e, [id]: String(h.error ?? st) }));
          void load();
        }
      }).catch(() => {
        setRunning((r) => { const n = { ...r }; delete n[id]; return n; });
        void load();
      });
    }
  }, 2000);

  const latest = useMemo(() => {
    const m = new Map<string, ScenarioResult>();
    for (const r of results) if (!m.has(r.scenarioId)) m.set(r.scenarioId, r); // results are newest-first
    return m;
  }, [results]);

  const run = async (id: string) => {
    setErrors((e) => { const n = { ...e }; delete n[id]; return n; });
    setRunning((r) => ({ ...r, [id]: "" }));
    setPhases((p) => ({ ...p, [id]: "queued" }));
    try {
      const handle = await scenariosApi.run(id);
      setRunning((r) => ({ ...r, [id]: handle }));
    } catch (e) {
      setRunning((r) => { const n = { ...r }; delete n[id]; return n; });
      setErrors((x) => ({ ...x, [id]: (e as Error).message }));
    }
  };

  const q = filter.trim().toLowerCase();
  const visible = (catalogue ?? []).filter((s) => !q || `${s.id} ${s.title} ${s.persona} ${s.kind}`.toLowerCase().includes(q));

  return (
    <>
      <div className={`scrim ${open ? "show" : ""}`} onClick={onClose} />
      <aside className={`drawer ${open ? "open" : ""}`} aria-hidden={!open}>
        <header className="drawer-head">
          <div>
            <div className="pane-title">Scenarios</div>
            <div className="pane-sub">
              {catalogue ? `${catalogue.length} scenarios · ${results.length} results` : offline ? "runner offline" : "loading…"}
              {Object.keys(running).length > 0 && <> · <span className="running-note">{Object.keys(running).length} running</span></>}
            </div>
          </div>
          <div className="drawer-actions">
            <input className="search" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <button className="icon-btn" onClick={onClose} title="Close">✕</button>
          </div>
        </header>

        <div className="drawer-body">
          {offline && (
            <Empty title="Scenarios server not running">
              Nothing answered on <code>localhost:4030</code>. Start the scenarios runner, then reopen this drawer.
              <div><button className="btn ghost" style={{ marginTop: 12 }} onClick={load}>Retry</button></div>
            </Empty>
          )}
          {!offline && catalogue && !catalogue.length && <Empty title="Catalogue is empty">Add a YAML file under sim/scenarios/catalog/.</Empty>}
          {!offline && LEVELS.map(({ level, name, measures }) => {
            const items = visible.filter((s) => s.level === level);
            if (!items.length) return null;
            return (
              <section key={level} className={`lvl lvl-${level}`}>
                <div className="lvl-head">
                  <span className="lvl-tag">L{level}</span>
                  <span className="lvl-name">{name}</span>
                  <span className="lvl-measures">measures: {measures}</span>
                  <span className="lvl-count">{items.length}</span>
                </div>
                {items.map((s) => {
                  const isRunning = s.id in running;
                  const r = s.latest ?? latest.get(s.id);
                  return (
                    <div key={s.id} className={`scn ${isRunning ? "running" : ""}`}>
                      <div className="scn-main">
                        <div className="scn-top">
                          <span className="scn-id">{s.id.split("-")[0]}</span>
                          <span className="scn-slug">{s.id.split("-").slice(1).join("-")}</span>
                        </div>
                        <div className="scn-title">{s.title}</div>
                        <div className="scn-meta">
                          <span className="scn-persona"><Avatar user={byUser.get(s.persona)} size={16} />{s.persona}</span>
                          {isRunning ? <span className="score running"><span className="spinner" /> running…{phases[s.id] && phases[s.id] !== "running" && <span className="phase">{phases[s.id]}</span>}</span> : <Score r={r} />}
                          {r && !isRunning && <span className="scn-when">{fmtTime(r.at)}</span>}
                        </div>
                        {errors[s.id] && <div className="form-err">{errors[s.id]}</div>}
                      </div>
                      <div className="scn-actions">
                        <button className="btn small" disabled={isRunning} onClick={() => run(s.id)}>{isRunning ? "Running" : "Run"}</button>
                        <button className="btn small ghost" onClick={() => onCompare(s.id)} title="Compare configs for this scenario">Compare</button>
                      </div>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      </aside>
    </>
  );
}
