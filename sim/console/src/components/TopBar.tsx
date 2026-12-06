// Top bar: service health pills (row 1), fault injection + agent config (row 2).
import { useState } from "react";
import { api, type AgentConfig, type ChaosMode, type Health, type ServiceHealth } from "../api.ts";
import { Segmented } from "./ui.tsx";

const ORDER = ["api", "auth", "geo", "logs", "code", "messaging", "genie", "agent", "scenarios"];
// geo/auth report their fault mode in /health (as `mode`, or `chaos` in older builds).
const chaosOf = (h?: ServiceHealth) => (h?.chaos ?? h?.mode) as ChaosMode | undefined;

function pillTone(name: string, h?: ServiceHealth): "ok" | "warn" | "bad" | "unknown" {
  if (!h) return "unknown";
  if (h.status === "down" || chaosOf(h) === "down") return "bad";
  if (h.status !== "ok" || chaosOf(h) === "slow") return "warn";
  if (name === "api" && h.deps && Object.values(h.deps as Record<string, string>).some((d) => d !== "ok")) return "warn";
  return "ok";
}

function pillNote(name: string, h?: ServiceHealth) {
  if (!h) return "";
  if (h.status === "down") return "down";
  const mode = chaosOf(h);
  if (mode && mode !== "ok") return mode;
  if (name === "api" && h.deps) {
    const bad = Object.entries(h.deps as Record<string, string>).filter(([, v]) => v !== "ok").map(([k]) => k);
    if (bad.length) return `${bad.join(", ")} ✗`;
  }
  if (name === "agent" && h.busy) return "busy";
  return "";
}

export function TopBar({
  health, config, agentUp, onConfig, onError,
}: {
  health: Health | null; config: AgentConfig | null; agentUp: boolean;
  onConfig: (patch: Partial<AgentConfig>) => void; onError: (msg: string) => void;
}) {
  const [pending, setPending] = useState<Record<string, ChaosMode>>({});

  const chaosValue = (svc: "geo" | "auth"): ChaosMode | undefined =>
    pending[svc] ?? chaosOf(health?.[svc]) ?? (health?.[svc]?.status === "ok" ? "ok" : undefined);

  const setChaos = async (svc: "geo" | "auth", mode: ChaosMode) => {
    setPending((p) => ({ ...p, [svc]: mode }));
    try {
      await api.chaos(svc, mode);
    } catch (e) {
      onError(`Chaos ${svc} → ${mode} failed: ${(e as Error).message}`);
    }
    // keep the optimistic value until the next health poll confirms it
    setTimeout(() => setPending((p) => { const n = { ...p }; delete n[svc]; return n; }), 2500);
  };

  const chaosOptions = [
    { value: "ok" as const, label: "ok", tone: "ok" as const },
    { value: "slow" as const, label: "slow", tone: "warn" as const },
    { value: "down" as const, label: "down", tone: "bad" as const },
  ];

  return (
    <header className="topbar">
      <div className="topbar-row">
        <div className="brand">
          <span className="brand-mark" />
          <span className="brand-name">Sim Console</span>
          <span className="brand-sub">Genie layer sandbox</span>
        </div>
        <div className="pills" aria-label="Service health">
          {ORDER.map((name) => {
            const h = health?.[name];
            const tone = pillTone(name, h);
            const note = pillNote(name, h);
            return (
              <span key={name} className={`pill p-${tone}`} title={h ? JSON.stringify(h, null, 1) : "checking…"}>
                <span className="dot" />
                {name}
                {note && <span className="pill-note">{note}</span>}
              </span>
            );
          })}
        </div>
      </div>
      <div className="topbar-row controls">
        <div className="ctl-group">
          <span className="ctl-title">Faults</span>
          {(["geo", "auth"] as const).map((svc) => (
            <label key={svc} className="ctl">
              <span className="ctl-label">{svc}</span>
              <Segmented label={`${svc} chaos`} value={chaosValue(svc)} options={chaosOptions}
                disabled={!health?.[svc]?.httpStatus} onChange={(m) => setChaos(svc, m)} />
            </label>
          ))}
        </div>
        <div className="ctl-sep" />
        <div className="ctl-group">
          <span className="ctl-title">Agent{!agentUp && <span className="ctl-offline">offline</span>}</span>
          <label className="ctl">
            <span className="ctl-label">Genie layer</span>
            <Segmented label="Genie layer" value={config?.genie} disabled={!agentUp || !config}
              options={[{ value: "off", label: "off" }, { value: "on", label: "on", tone: "accent" }]}
              onChange={(genie) => onConfig({ genie })} />
          </label>
          <label className="ctl">
            <span className="ctl-label">Caution line</span>
            <Segmented label="Caution line" value={config?.caution} disabled={!agentUp || !config}
              options={[{ value: "on", label: "on" }, { value: "off", label: "off" }]}
              onChange={(caution) => onConfig({ caution })} />
          </label>
          <label className="ctl">
            <span className="ctl-label">Replies</span>
            <Segmented label="Reply mode" value={config?.mode} disabled={!agentUp || !config}
              options={[{ value: "auto", label: "auto" }, { value: "approve", label: "approve" }]}
              onChange={(mode) => onConfig({ mode })} />
          </label>
        </div>
      </div>
    </header>
  );
}
