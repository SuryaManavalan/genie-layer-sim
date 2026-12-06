// The Genie layer hook point. Every run goes through gate.beforeRun and gate.afterRun.
// With genie "off" this is a pass-through (the ungated baseline). With genie "on" the gate is
// loaded from sim/genie/index.ts, which is where the Genie layer is built (interview day).
import type { AgentConfig } from "./config.ts";

export type ThreadMessage = { id: string; authorId: string; authorName: string; text: string; ts: string };

export interface RunContext {
  runId: string;
  thread: ThreadMessage[]; // the whole thread, oldest first, including the question
  question: ThreadMessage; // the message that triggered this run
  asker: { id: string; name: string; kind: string };
  config: AgentConfig;
}

export type BeforeRunResult =
  | { action: "continue"; question?: string; systemAddendum?: string }
  | { action: "reply"; text: string };

export type AfterRunResult = { action: "post" | "block"; text: string };

export interface ReplyGate {
  name: string;
  beforeRun?(ctx: RunContext): Promise<BeforeRunResult>;
  afterRun?(ctx: RunContext, draft: string, events: unknown[]): Promise<AfterRunResult>;
}

export const passThrough: ReplyGate = { name: "pass-through" };

export async function loadGate(config: AgentConfig): Promise<ReplyGate> {
  if (config.genie !== "on") return passThrough;
  // Re-imported on every run (cache-busted) so edits to the Genie layer apply without a restart.
  const mod = await import(`../../genie/index.ts?v=${Date.now()}`);
  return (mod.genieGate ?? mod.default) as ReplyGate;
}
