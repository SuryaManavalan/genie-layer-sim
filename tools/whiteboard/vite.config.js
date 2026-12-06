// Whiteboard dev server: serves the Excalidraw editor and a tiny file API over docs/.
// Boards are plain .excalidraw JSON files under docs/. The browser autosaves to them,
// and changes made on disk (by an agent) are pushed to open browsers via SSE.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const docsDir = path.join(repoRoot, "docs");
export const PORT = 5199;

// Resolve a repo-relative path and make sure it stays inside docs/ with an allowed extension.
function safePath(rel, exts) {
  if (!rel) throw new Error("missing path");
  const abs = path.resolve(repoRoot, rel);
  if (!abs.startsWith(docsDir + path.sep)) throw new Error("path must be inside docs/");
  if (!exts.some((e) => abs.endsWith(e))) throw new Error(`path must end with ${exts.join(" or ")}`);
  return abs;
}

function listBoards(dir = docsDir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) listBoards(abs, out);
    else if (entry.name.endsWith(".excalidraw")) out.push(path.relative(repoRoot, abs).split(path.sep).join("/"));
  }
  return out.sort();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function boardApi() {
  const clients = new Set();
  const lastWritten = new Map(); // abs path -> content we wrote on behalf of a browser (echo suppression)

  return {
    name: "board-api",
    configureServer(server) {
      fs.mkdirSync(docsDir, { recursive: true });
      server.watcher.add(docsDir);
      const onFsChange = (abs) => {
        if (!abs.endsWith(".excalidraw") || !abs.startsWith(docsDir)) return;
        let content = null;
        try { content = fs.readFileSync(abs, "utf8"); } catch { /* deleted */ }
        if (content !== null && lastWritten.get(abs) === content) return; // our own save
        const rel = path.relative(repoRoot, abs).split(path.sep).join("/");
        for (const res of clients) res.write(`data: ${JSON.stringify({ path: rel })}\n\n`);
      };
      server.watcher.on("change", onFsChange);
      server.watcher.on("add", onFsChange);

      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, "http://x");
        if (!url.pathname.startsWith("/api/")) return next();
        const send = (code, body, type = "application/json") => {
          res.statusCode = code;
          res.setHeader("Content-Type", type);
          res.end(typeof body === "string" ? body : JSON.stringify(body));
        };
        try {
          if (url.pathname === "/api/events") {
            res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
            res.write(": connected\n\n");
            clients.add(res);
            req.on("close", () => clients.delete(res));
            return;
          }
          if (url.pathname === "/api/boards") return send(200, listBoards());
          if (url.pathname === "/api/board") {
            const abs = safePath(url.searchParams.get("path"), [".excalidraw"]);
            if (req.method === "GET") {
              if (!fs.existsSync(abs)) return send(404, { error: "board not found" });
              return send(200, fs.readFileSync(abs, "utf8"));
            }
            if (req.method === "PUT") {
              const body = (await readBody(req)).toString("utf8");
              JSON.parse(body); // refuse to write garbage
              lastWritten.set(abs, body);
              fs.mkdirSync(path.dirname(abs), { recursive: true });
              fs.writeFileSync(abs, body);
              return send(200, { ok: true });
            }
          }
          if (url.pathname === "/api/png" && req.method === "PUT") {
            const abs = safePath(url.searchParams.get("path"), [".png"]);
            fs.writeFileSync(abs, await readBody(req));
            return send(200, { ok: true });
          }
          send(404, { error: "unknown endpoint" });
        } catch (err) {
          send(400, { error: String(err.message || err) });
        }
      });
    },
  };
}

export default defineConfig({
  root: here,
  // Serve Excalidraw's bundled fonts locally (window.EXCALIDRAW_ASSET_PATH = "/").
  publicDir: path.join(repoRoot, "node_modules/@excalidraw/excalidraw/dist/prod"),
  plugins: [react(), boardApi()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  server: { port: PORT, strictPort: true, open: false },
});
