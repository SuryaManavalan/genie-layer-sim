// Left rail: channels, scenario tools, live-stream status.
import type { Channel } from "../api.ts";

export function Sidebar({
  channels, channelId, onChannel, onScenarios, onCompare, streams, drawerOpen, compareOpen,
}: {
  channels: Channel[]; channelId: string; onChannel: (id: string) => void;
  onScenarios: () => void; onCompare: () => void;
  streams: { messaging: boolean; agent: boolean }; drawerOpen: boolean; compareOpen: boolean;
}) {
  return (
    <nav className="sidebar">
      <div className="side-section">
        <div className="side-title">Channels</div>
        {channels.map((c) => (
          <button key={c.id} className={`side-item ${c.id === channelId && !compareOpen ? "active" : ""}`} onClick={() => onChannel(c.id)} title={c.topic}>
            <span className="hash">#</span>
            {c.name}
          </button>
        ))}
        {!channels.length && <div className="side-muted">messaging unreachable</div>}
      </div>

      <div className="side-section">
        <div className="side-title">Evaluate</div>
        <button className={`side-item ${drawerOpen ? "active" : ""}`} onClick={onScenarios}>
          <span className="side-icon">▤</span>
          Scenarios
          <span className="side-kbd">▸</span>
        </button>
        <button className={`side-item ${compareOpen ? "active" : ""}`} onClick={onCompare}>
          <span className="side-icon">⇆</span>
          Compare configs
        </button>
      </div>

      <div className="side-foot">
        <div className={`stream ${streams.messaging ? "up" : ""}`}><span className="dot" />messaging stream</div>
        <div className={`stream ${streams.agent ? "up" : ""}`}><span className="dot" />agent stream</div>
      </div>
    </nav>
  );
}
