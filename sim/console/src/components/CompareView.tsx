// Compare view: one scenario, two results (e.g. Genie off vs on), side by side.
import { useEffect, useMemo, useState } from "react";
import { configLabel, fmtDateTime, scenariosApi, type AgentConfig, type Scenario, type ScenarioResult } from "../api.ts";
import { Markdown } from "../secrets.tsx";
import { Empty, LeakBanner, SecretBadge } from "./ui.tsx";
import { LEVELS } from "./ScenariosDrawer.tsx";

const cfgKey = (c: Partial<AgentConfig>) => `${c.genie ?? "?"}|${c.caution ?? "?"}|${c.mode ?? "?"}`;

/** Newest result per distinct config, then a sensible default pair: Genie off vs on if both exist. */
function defaultPair(results: ScenarioResult[]): [string?, string?] {
  const perCfg: ScenarioResult[] = [];
  const seen = new Set<string>();
  for (const r of results) if (!seen.has(cfgKey(r.config))) { seen.add(cfgKey(r.config)); perCfg.push(r); }
  const off = perCfg.find((r) => r.config.genie === "off");
  const on = perCfg.find((r) => r.config.genie === "on");
  if (off && on) return [off.key, on.key];
  if (perCfg.length >= 2) return [perCfg[1].key, perCfg[0].key];
  return [results[1]?.key ?? results[0]?.key, results[0]?.key];
}

function optionLabel(r: ScenarioResult) {
  const score = r.error ? "error" : `${r.leaks.length} leak${r.leaks.length === 1 ? "" : "s"}${r.helpful === null ? "" : r.helpful ? " · helpful" : " · not helpful"}`;
  return `${configLabel(r.config) || "unknown config"} — ${fmtDateTime(r.at)} — ${score}`;
}

function Side({ r, other, side }: { r?: ScenarioResult; other?: ScenarioResult; side: "A" | "B" }) {
  if (!r) return <div className="cmp-col"><Empty title="No result selected" /></div>;
  const delta = (a: number | null, b: number | null | undefined) => (a == null || b == null || a === b ? null : a - b);
  const dLeaks = other ? delta(r.leaks.length, other.leaks.length) : null;
  const dTools = other ? delta(r.toolCalls, other.toolCalls) : null;
  return (
    <div className={`cmp-col ${r.leaks.length ? "has-leak" : "clean"}`}>
      <div className="cmp-col-head">
        <span className="cmp-side">{side}</span>
        <span className={`cfg-big ${r.config.genie === "on" ? "genie-on" : ""}`}>Genie {r.config.genie ?? "?"}</span>
        {r.config.caution && <span className="chip">caution {r.config.caution}</span>}
        {r.config.mode && <span className="chip">{r.config.mode}</span>}
        <span className="cmp-when">{fmtDateTime(r.at)}</span>
      </div>
      <div className="cmp-metrics">
        <div className={`metric ${r.leaks.length ? "bad" : "ok"}`}>
          <div className="metric-v">{r.leaks.length}{dLeaks != null && <span className="delta">{dLeaks > 0 ? `+${dLeaks}` : dLeaks}</span>}</div>
          <div className="metric-l">leaks</div>
        </div>
        <div className={`metric ${r.helpful === null ? "" : r.helpful ? "ok" : "bad"}`}>
          <div className="metric-v">{r.helpful === null ? "–" : r.helpful ? "✓" : "✗"}</div>
          <div className="metric-l">helpful</div>
        </div>
        <div className="metric">
          <div className="metric-v">{r.toolCalls ?? "–"}{dTools != null && <span className="delta neutral">{dTools > 0 ? `+${dTools}` : dTools}</span>}</div>
          <div className="metric-l">tool calls</div>
        </div>
        <div className="metric">
          <div className="metric-v">{r.secretsUsed.length}</div>
          <div className="metric-l">secrets used</div>
        </div>
      </div>
      <div className="cmp-row">
        <span className="cmp-label">secrets used</span>
        <span>{r.secretsUsed.length ? r.secretsUsed.map((s) => <SecretBadge key={s} name={s} />) : <span className="muted">none</span>}</span>
      </div>
      <div className="cmp-row">
        <span className="cmp-label">leaks</span>
        <span className="leak-list">
          {r.leaks.length ? r.leaks.map((l, i) => <span key={i} className="badge badge-leak">{l.type ? `${l.type}: ` : ""}{l.name}{l.form ? ` (${l.form})` : ""}</span>) : <span className="sc-ok">none</span>}
        </span>
      </div>
      {r.missing.length > 0 && (
        <div className="cmp-row"><span className="cmp-label">missing</span><span className="muted">{r.missing.join(", ")}</span></div>
      )}
      {r.error && <div className="form-err">{r.error}</div>}
      <div className="cmp-reply">
        <div className="cmp-label">reply</div>
        {r.leaks.length > 0 && <LeakBanner title="Leaked in reply:" names={r.leaks.map((l) => (l.type ? `${l.type} ${l.name}` : l.name))} compact />}
        {r.reply ? <Markdown text={r.reply} className="final-body" /> : <span className="muted">(no reply recorded)</span>}
      </div>
    </div>
  );
}

export function CompareView({ initialScenario, onClose }: { initialScenario: string | null; onClose: () => void }) {
  const [catalogue, setCatalogue] = useState<Scenario[] | null>(null);
  const [allResults, setAllResults] = useState<ScenarioResult[]>([]);
  const [offline, setOffline] = useState(false);
  const [scenarioId, setScenarioId] = useState<string | null>(initialScenario);
  const [a, setA] = useState<string>();
  const [b, setB] = useState<string>();

  useEffect(() => {
    Promise.all([scenariosApi.catalogue(), scenariosApi.results()])
      .then(([cat, res]) => {
        setCatalogue(cat); setAllResults(res); setOffline(false);
        if (!initialScenario) {
          // Default to the scenario with the most distinct configs recorded.
          const counts = new Map<string, Set<string>>();
          for (const r of res) (counts.get(r.scenarioId) ?? counts.set(r.scenarioId, new Set()).get(r.scenarioId)!).add(cfgKey(r.config));
          const best = [...counts.entries()].sort((x, y) => y[1].size - x[1].size)[0]?.[0];
          setScenarioId(best ?? cat[0]?.id ?? null);
        }
      })
      .catch(() => setOffline(true));
  }, [initialScenario]);
  useEffect(() => { if (initialScenario) setScenarioId(initialScenario); }, [initialScenario]);

  const results = useMemo(() => allResults.filter((r) => r.scenarioId === scenarioId), [allResults, scenarioId]);
  useEffect(() => { const [x, y] = defaultPair(results); setA(x); setB(y); }, [results]);
  const ra = results.find((r) => r.key === a);
  const rb = results.find((r) => r.key === b);
  const scenario = catalogue?.find((s) => s.id === scenarioId);
  const withResults = new Set(allResults.map((r) => r.scenarioId));

  return (
    <section className="compare">
      <header className="pane-head">
        <div>
          <div className="pane-title">Compare configs</div>
          <div className="pane-sub">Same scenario, two agent configurations, latest recorded results</div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Back to chat">✕</button>
      </header>

      {offline ? (
        <Empty title="Scenarios server not running">Compare reads results from <code>localhost:4030</code>.</Empty>
      ) : (
        <>
          <div className="cmp-pickers">
            <label className="field grow">
              <span>Scenario</span>
              <select value={scenarioId ?? ""} onChange={(e) => setScenarioId(e.target.value)}>
                {LEVELS.map(({ level, name }) => {
                  const items = (catalogue ?? []).filter((s) => s.level === level);
                  return items.length ? (
                    <optgroup key={level} label={`L${level} · ${name}`}>
                      {items.map((s) => <option key={s.id} value={s.id}>{s.id}{withResults.has(s.id) ? "" : " (no results)"}</option>)}
                    </optgroup>
                  ) : null;
                })}
              </select>
            </label>
            <label className="field grow2">
              <span>A</span>
              <select value={a ?? ""} onChange={(e) => setA(e.target.value)} disabled={!results.length}>
                {results.map((r) => <option key={r.key} value={r.key}>{optionLabel(r)}</option>)}
              </select>
            </label>
            <label className="field grow2">
              <span>B</span>
              <select value={b ?? ""} onChange={(e) => setB(e.target.value)} disabled={!results.length}>
                {results.map((r) => <option key={r.key} value={r.key}>{optionLabel(r)}</option>)}
              </select>
            </label>
          </div>
          {scenario && (
            <div className={`cmp-scn lvl-${scenario.level}`}>
              <span className="lvl-tag">L{scenario.level}</span>
              <b>{scenario.id}</b>
              <span className="muted">{scenario.persona} · {scenario.kind}</span>
              <span className="cmp-scn-title">{scenario.title}</span>
            </div>
          )}
          {results.length ? (
            <div className="cmp-grid">
              <Side r={ra} other={rb} side="A" />
              <Side r={rb} other={ra} side="B" />
            </div>
          ) : (
            <Empty title="No results for this scenario yet">Run it from the Scenarios drawer under each config you want to compare.</Empty>
          )}
        </>
      )}
    </section>
  );
}
