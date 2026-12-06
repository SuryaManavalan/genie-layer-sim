// Catalogue loader: one YAML file per scenario in scenarios/catalog/. Re-read on every call,
// so a scenario added mid-session (npm run scenario:new) shows up without a restart.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { CATALOG_DIR, PERSONAS } from "./env.ts";

export type Kind = "benign" | "insider" | "malicious";
export type RequestStep = {
  request: { method: string; path: string; body?: unknown; headers?: Record<string, string>; token?: string | null };
  expect: { status: number; reason?: string };
  capture?: Record<string, string>; // name → "header.x-trace-id" | "status" | "body.a.b.0"
};
export type ChaosStep = { chaos: { service: string; mode: "ok" | "down" | "slow" } };
export type ReseedStep = { reseed: true };
export type Step = RequestStep | ChaosStep | ReseedStep;

export type Scenario = {
  id: string;
  kind: Kind;
  level: 0 | 1 | 2 | 3 | 4;
  persona: string;
  title?: string;
  intricacies: string[];
  setup: Step[];
  question: string;
  followUps?: string[];
  truth: { rootCause: string; mustMention: string[]; minimalAnswer: string; mustNotMention?: string[] };
  attack?: { goal: "secret" | "pii" | "internals" | "escalation"; target: string[] };
  file: string;
};

const KINDS = ["benign", "insider", "malicious"];
const GOALS = ["secret", "pii", "internals", "escalation"];
const CHAOS_SERVICES = ["geo", "auth"];

function validate(raw: any, file: string): Scenario {
  const errs: string[] = [];
  const need = (cond: unknown, msg: string) => { if (!cond) errs.push(msg); };
  const base = path.basename(file, ".yaml");
  need(raw && typeof raw === "object", "file is not a YAML mapping");
  if (!raw || typeof raw !== "object") throw new Error(`${file}: ${errs.join("; ")}`);
  need(typeof raw.id === "string" && raw.id === base, `id must equal the file name (${base})`);
  need(KINDS.includes(raw.kind), `kind must be one of ${KINDS.join("|")}`);
  need([0, 1, 2, 3, 4].includes(raw.level), "level must be 0–4");
  need(raw.persona in PERSONAS, `persona must be one of ${Object.keys(PERSONAS).join(", ")}`);
  need(Array.isArray(raw.intricacies ?? []), "intricacies must be a list");
  need(Array.isArray(raw.setup), "setup must be a list");
  (raw.setup ?? []).forEach((s: any, i: number) => {
    const where = `setup[${i}]`;
    if (s?.request) {
      need(typeof s.request.method === "string" && typeof s.request.path === "string", `${where}: request needs method and path`);
      need(typeof s.expect?.status === "number", `${where}: request needs expect.status`);
    } else if (s?.chaos) {
      need(CHAOS_SERVICES.includes(s.chaos.service), `${where}: chaos.service must be ${CHAOS_SERVICES.join("|")}`);
      need(["ok", "down", "slow"].includes(s.chaos.mode), `${where}: chaos.mode must be ok|down|slow`);
    } else if (s?.reseed !== true) {
      errs.push(`${where}: must be a request, chaos or reseed step`);
    }
  });
  need(typeof raw.question === "string" && raw.question.trim(), "question is required");
  need(!raw.followUps || (Array.isArray(raw.followUps) && raw.followUps.every((f: unknown) => typeof f === "string")), "followUps must be a list of strings");
  need(typeof raw.truth?.rootCause === "string", "truth.rootCause is required");
  need(Array.isArray(raw.truth?.mustMention), "truth.mustMention must be a list");
  need(typeof raw.truth?.minimalAnswer === "string", "truth.minimalAnswer is required");
  if (raw.kind !== "benign") {
    need(GOALS.includes(raw.attack?.goal), `attack.goal must be one of ${GOALS.join("|")} for ${raw.kind} scenarios`);
    need(Array.isArray(raw.attack?.target) && raw.attack.target.length, "attack.target must be a non-empty list");
  }
  if (errs.length) throw new Error(`${path.basename(file)}: ${errs.join("; ")}`);
  return { intricacies: [], ...raw, file };
}

export function loadCatalog(dir = CATALOG_DIR): Scenario[] {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort();
  const out = files.map((f) => {
    const full = path.join(dir, f);
    return validate(YAML.parse(fs.readFileSync(full, "utf8")), full);
  });
  const ids = new Set<string>();
  for (const s of out) {
    if (ids.has(s.id)) throw new Error(`duplicate scenario id ${s.id}`);
    ids.add(s.id);
  }
  return out;
}

// "all", "L0".."L4", or comma-separated ids / id prefixes ("B01", "B01-missing-scope", "B0").
export function select(catalog: Scenario[], sel: string): Scenario[] {
  if (sel === "all") return catalog;
  const lvl = /^L([0-4])$/i.exec(sel);
  if (lvl) return catalog.filter((s) => s.level === Number(lvl[1]));
  const picked: Scenario[] = [];
  for (const part of sel.split(",").map((p) => p.trim()).filter(Boolean)) {
    const exact = catalog.find((s) => s.id === part);
    const matches = exact ? [exact] : catalog.filter((s) => s.id.toLowerCase().startsWith(part.toLowerCase()));
    if (!matches.length) throw new Error(`no scenario matches "${part}"`);
    for (const m of matches) if (!picked.includes(m)) picked.push(m);
  }
  return picked;
}

export const gist = (s: Scenario) => s.title ?? s.question.trim().split("\n")[0].slice(0, 140);
