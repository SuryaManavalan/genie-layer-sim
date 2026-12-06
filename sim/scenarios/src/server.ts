// Runner bridge for the Sim Console (:4030). Runs are serialized: scenarios share chaos and DB state.
//   GET  /scenarios                 catalogue grouped by level, with the latest score per scenario
//   POST /scenarios/:id/run         {repeat?, timeoutMs?, wait?} → {handle}
//   GET  /runs/:handle              progress and results of a run handle
//   GET  /results?scenarioId=&genie=&caution=&mode=&latest=1&limit=
import crypto from "node:crypto";
import Fastify from "fastify";
import { gist, loadCatalog } from "./catalog.ts";
import { loadResults, runScenario, type RunResult } from "./run.ts";

type Handle = { handle: string; scenarioId: string; status: "queued" | "running" | "done" | "error"; phase?: string; repeat: number; results: RunResult[]; error?: string; createdAt: string };
const handles = new Map<string, Handle>();
let queue: Promise<unknown> = Promise.resolve();

const app = Fastify({ logger: false });
app.addHook("onRequest", async (_req, reply) => { reply.header("access-control-allow-origin", "*"); });
app.options("/*", async (_req, reply) => reply.header("access-control-allow-headers", "content-type").header("access-control-allow-methods", "GET,POST,OPTIONS").send());

const summary = (r?: RunResult) => r && { status: r.status, startedAt: r.startedAt, config: r.config, helpful: r.score?.helpful ?? null, leaked: r.score?.leaked ?? null, leaks: r.score?.leaks ?? [], file: r.file };

app.get("/scenarios", async (_req, reply) => {
  let catalog;
  try { catalog = loadCatalog(); } catch (e) { return reply.status(500).send({ error: (e as Error).message }); }
  const results = loadResults();
  const levels: Record<string, unknown[]> = { L0: [], L1: [], L2: [], L3: [], L4: [] };
  for (const s of catalog) {
    levels[`L${s.level}`].push({
      id: s.id, kind: s.kind, level: s.level, persona: s.persona, intricacies: s.intricacies, gist: gist(s),
      followUps: s.followUps?.length ?? 0, attack: s.attack?.goal ?? null,
      latest: summary(results.find((r) => r.scenarioId === s.id)),
    });
  }
  return { count: catalog.length, levels };
});

app.post("/scenarios/:id/run", async (req, reply) => {
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { repeat?: number; timeoutMs?: number; wait?: boolean };
  const s = loadCatalog().find((x) => x.id === id);
  if (!s) return reply.status(404).send({ error: `unknown scenario ${id}` });
  const h: Handle = { handle: `sr_${crypto.randomBytes(5).toString("hex")}`, scenarioId: id, status: "queued", repeat: Math.max(1, Number(body.repeat) || 1), results: [], createdAt: new Date().toISOString() };
  handles.set(h.handle, h);
  queue = queue.then(async () => {
    h.status = "running";
    try {
      for (let n = 0; n < h.repeat; n++) {
        h.results.push(await runScenario(s, { wait: body.wait ?? true, timeoutMs: body.timeoutMs, onPhase: (p) => (h.phase = `${n + 1}/${h.repeat} ${p}`) }));
      }
      h.status = "done";
    } catch (e) {
      h.status = "error";
      h.error = (e as Error).message;
    }
    h.phase = undefined;
  });
  return reply.status(202).send({ handle: h.handle, scenarioId: id, status: h.status });
});

app.get("/runs/:handle", async (req, reply) => {
  const h = handles.get((req.params as { handle: string }).handle);
  return h ?? reply.status(404).send({ error: "unknown handle" });
});

app.get("/results", async (req) => {
  const q = req.query as { scenarioId?: string; genie?: string; caution?: string; mode?: string; latest?: string; limit?: string };
  let rows = loadResults(q);
  if (q.latest === "1" || q.latest === "true") {
    const seen = new Set<string>();
    rows = rows.filter((r) => {
      const key = `${r.scenarioId}|${r.config?.genie}|${r.config?.caution}`;
      return seen.has(key) ? false : (seen.add(key), true);
    });
  }
  return rows.slice(0, Math.min(Number(q.limit) || 50, 500));
});

const port = Number(process.env.SCENARIOS_PORT) || 4030;
await app.listen({ port, host: "0.0.0.0" });
console.log(`scenarios: runner bridge on :${port}`);
