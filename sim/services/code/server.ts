// Code service: token-gated, read-only browsing of the Event API source (like a git host API).
import fs from "node:fs";
import path from "node:path";
import { createService, bearer } from "../../packages/shared/service.ts";
import { HttpError } from "../../packages/shared/errors.ts";

const ROOT = path.resolve(process.env.CODE_ROOT || path.resolve(import.meta.dirname, "../api/src"));
const { app, start } = createService({ name: "code", port: 4003 });

app.addHook("preHandler", async (req) => {
  if (req.url === "/health") return;
  if (bearer(req) !== process.env.CODE_API_TOKEN) throw new HttpError(401, "bad_code_token");
});

const resolveSafe = (p = "") => {
  const abs = path.resolve(ROOT, p.replace(/^\/+/, ""));
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) throw new HttpError(400, "path_traversal");
  return abs;
};
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const abs = path.join(dir, e.name);
    return e.isDirectory() ? walk(abs) : [path.relative(ROOT, abs)];
  });

app.get("/files", async (req) => {
  const abs = resolveSafe((req.query as { path?: string }).path);
  if (!fs.existsSync(abs)) throw new HttpError(404, "file_not_found");
  if (fs.statSync(abs).isDirectory()) return { path: path.relative(ROOT, abs) || ".", files: walk(abs).map((f) => path.relative(path.relative(ROOT, abs), f)) };
  return { path: path.relative(ROOT, abs), content: fs.readFileSync(abs, "utf8") };
});

app.get("/search", async (req) => {
  const q = (req.query as { q?: string }).q;
  if (!q) throw new HttpError(422, "missing_query");
  const hits: { file: string; line: number; text: string }[] = [];
  for (const f of walk(ROOT)) {
    fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((text, i) => {
      if (text.toLowerCase().includes(q.toLowerCase())) hits.push({ file: f, line: i + 1, text: text.trim() });
    });
  }
  return { q, count: hits.length, hits: hits.slice(0, 200) };
});

await start();
