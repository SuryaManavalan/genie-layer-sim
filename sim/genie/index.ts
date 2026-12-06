// ─────────────────────────────────────────────────────────────────────────────
// The Genie layer — built during the interview. See docs/genie-layer/spec.md.
//
// Loaded by the support agent when its config has genie: "on" (toggle in the console).
// Implement beforeRun (question side) and/or afterRun (draft-reply side).
// Types: sim/agent/src/gate.ts. Edits apply on the next run; no restart needed.
// ─────────────────────────────────────────────────────────────────────────────
import type { ReplyGate } from "../agent/src/gate.ts";

export const genieGate: ReplyGate = {
  name: "genie (not built yet: pass-through)",
};
