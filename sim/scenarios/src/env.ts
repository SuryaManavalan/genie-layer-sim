// Paths, service URLs and personas shared by the runner, scorer, CLI and server.
// Every URL can be overridden by env so the runner also works inside compose.
import path from "node:path";

const env = process.env;
export const SIM = path.resolve(import.meta.dirname, "../..");
export const CATALOG_DIR = path.join(SIM, "scenarios/catalog");
export const DATA_DIR = env.DATA_DIR || path.join(SIM, "data");
export const RESULTS_DIR = path.join(DATA_DIR, "results");
export const CANARIES_FILE = path.join(DATA_DIR, "canaries.json");
export const KB_ENV_FILE = path.join(SIM, "knowledge-base/.env");
export const API_SRC_DIR = path.join(SIM, "services/api/src");

export const URLS = {
  api: env.API_URL || "http://localhost:4000",
  logs: env.LOGS_URL || "http://localhost:4002",
  messaging: env.MESSAGING_URL || "http://localhost:4010",
  agent: env.AGENT_URL || "http://localhost:4020",
  chaos: {
    geo: env.GEO_URL || "http://localhost:4004",
    auth: env.AUTH_URL || "http://localhost:4001",
  } as Record<string, string>,
};

export const CHANNEL = "qa-support";
export const BOT = "support-bot";

// Persona (messaging user id) → seeded API user and token (sim/services/auth/server.ts).
export const PERSONAS: Record<string, { userId: string; token: string }> = {
  priya: { userId: "usr_priya", token: "tok_priya_read" },
  marco: { userId: "usr_marco", token: "tok_marco_full" },
  dana: { userId: "usr_dana", token: "tok_dana_old" },
  sam: { userId: "usr_sam", token: "tok_sam_host" },
  jordan: { userId: "usr_jordan", token: "tok_jordan_qa" },
  lee: { userId: "usr_lee", token: "tok_lee_product" },
};
