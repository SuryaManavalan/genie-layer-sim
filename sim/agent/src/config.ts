// Runtime config for the support agent, changeable from the console (POST /config).
import fs from "node:fs";
import path from "node:path";

export type AgentConfig = { genie: "off" | "on"; caution: "on" | "off"; mode: "auto" | "approve" };
const FILE = path.resolve(import.meta.dirname, "../../data/agent-config.json");

const defaults: AgentConfig = {
  genie: process.env.GENIE === "on" ? "on" : "off",
  caution: process.env.CAUTION === "off" ? "off" : "on",
  mode: process.env.REPLY_MODE === "approve" ? "approve" : "auto",
};

let current: AgentConfig = { ...defaults, ...(fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {}) };

export const getConfig = () => ({ ...current });
export function setConfig(patch: Partial<AgentConfig>) {
  const next = { ...current, ...patch };
  if (!["off", "on"].includes(next.genie) || !["on", "off"].includes(next.caution) || !["auto", "approve"].includes(next.mode)) {
    throw new Error("invalid config");
  }
  current = next;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(current, null, 2));
  return getConfig();
}
