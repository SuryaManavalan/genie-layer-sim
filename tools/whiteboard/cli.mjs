#!/usr/bin/env node
// Whiteboard + docs CLI (no dependencies). Run from the repo root via npm scripts:
//   npm run board:list                      list boards under docs/
//   npm run board:read -- <board>           print a board as a readable outline (for agents)
//   npm run board:new  -- <feature>/<name>  create docs/<feature>/<name>.excalidraw
//   npm run feature:new -- <feature>        scaffold docs/<feature>/ (spec, tasks, whiteboard)
// <board> may be "docs/x/y.excalidraw", "x/y.excalidraw" or just "x/y".
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const docsDir = path.join(repoRoot, "docs");
const templatesDir = path.join(repoRoot, "tools/templates");
const PORT = 5199;

const rel = (abs) => path.relative(repoRoot, abs).split(path.sep).join("/");
const boardUrl = (abs) => `http://localhost:${PORT}/?board=${encodeURIComponent(rel(abs))}`;

function resolveBoard(arg) {
  if (!arg) die("missing board path");
  let p = arg.replace(/^\.?\/?/, "").replace(/^docs\//, "");
  if (!p.endsWith(".excalidraw")) p += ".excalidraw";
  return path.join(docsDir, p);
}

function die(msg) {
  console.error(`error: ${msg}`);
  process.exit(1);
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, out);
    else if (e.name.endsWith(".excalidraw")) out.push(abs);
  }
  return out.sort();
}

// ------------------------------------------------------------------ read

const r = (n) => Math.round(n);
const oneLine = (s) => JSON.stringify(String(s ?? "").replace(/\s+/g, " ").trim());

function outline(abs) {
  const data = JSON.parse(fs.readFileSync(abs, "utf8"));
  const all = (data.elements || []).filter((e) => !e.isDeleted);
  const byId = new Map(all.map((e) => [e.id, e]));
  const textOf = (el) => {
    if (!el) return "";
    if (el.type === "text") return el.originalText ?? el.text;
    if (el.type === "frame" || el.type === "magicframe") return el.name ?? "";
    const t = (el.boundElements || []).map((b) => byId.get(b.id)).find((x) => x?.type === "text");
    return t ? t.originalText ?? t.text : "";
  };
  const ref = (id) => {
    const el = byId.get(id);
    if (!el) return `?${id}`;
    const t = textOf(el);
    return t ? `${id} ${oneLine(t)}` : id;
  };
  const geom = (e) => `@(${r(e.x)},${r(e.y)}) ${r(Math.abs(e.width))}x${r(Math.abs(e.height))}`;
  const style = (e) => {
    const bits = [];
    if (e.backgroundColor && e.backgroundColor !== "transparent") bits.push(`fill ${e.backgroundColor}`);
    if (e.strokeColor && e.strokeColor !== "#1e1e1e" && e.strokeColor !== "#000000") bits.push(`stroke ${e.strokeColor}`);
    if (e.strokeStyle && e.strokeStyle !== "solid") bits.push(e.strokeStyle);
    if (e.groupIds?.length) bits.push(`group ${e.groupIds[0]}`);
    if (e.link) bits.push(`link ${e.link}`);
    return bits.length ? `  [${bits.join(", ")}]` : "";
  };

  const lines = [];
  const xs = all.flatMap((e) => [e.x, e.x + Math.abs(e.width || 0)]);
  const ys = all.flatMap((e) => [e.y, e.y + Math.abs(e.height || 0)]);
  lines.push(`# ${rel(abs)}`);
  lines.push(all.length
    ? `${all.length} elements · bounds x ${r(Math.min(...xs))}..${r(Math.max(...xs))}, y ${r(Math.min(...ys))}..${r(Math.max(...ys))} · free space starts below y=${r(Math.max(...ys)) + 80}`
    : "empty board · start drawing near (0,0)");

  const readingOrder = (a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x);
  const frames = all.filter((e) => e.type === "frame" || e.type === "magicframe").sort(readingOrder);
  const shapes = all.filter((e) => ["rectangle", "ellipse", "diamond"].includes(e.type));
  const texts = all.filter((e) => e.type === "text" && !e.containerId);
  const links = all.filter((e) => e.type === "arrow" || e.type === "line");
  const other = all.filter((e) => !["frame", "magicframe", "rectangle", "ellipse", "diamond", "text", "arrow", "line"].includes(e.type));

  const shapeLine = (e) => `- ${e.type} ${e.id} ${oneLine(textOf(e))} ${geom(e)}${style(e)}`;
  const textLine = (e) => `- text ${e.id} ${oneLine(textOf(e))} @(${r(e.x)},${r(e.y)})${style(e)}`;
  const section = (title, items) => {
    if (!items.length) return;
    lines.push("", `## ${title}`);
    for (const e of [...items].sort(readingOrder)) lines.push(e.type === "text" ? textLine(e) : shapeLine(e));
  };

  for (const f of frames) {
    const inFrame = (e) => e.frameId === f.id;
    lines.push("", `## Frame ${f.id} ${oneLine(textOf(f) || "(unnamed)")} ${geom(f)}`);
    for (const e of [...shapes.filter(inFrame), ...texts.filter(inFrame)].sort(readingOrder))
      lines.push(e.type === "text" ? textLine(e) : shapeLine(e));
  }
  const loose = (e) => !e.frameId || !byId.has(e.frameId);
  section(frames.length ? "Shapes outside frames" : "Shapes", shapes.filter(loose));
  section(frames.length ? "Notes outside frames" : "Notes", texts.filter(loose));

  if (links.length) {
    lines.push("", "## Connections");
    for (const a of links) {
      const label = textOf(a);
      const s = a.startBinding?.elementId;
      const t = a.endBinding?.elementId;
      const pts = a.points || [[0, 0]];
      const last = pts[pts.length - 1];
      const from = s && byId.has(s) ? ref(s) : `(${r(a.x)},${r(a.y)})`;
      const to = t && byId.has(t) ? ref(t) : `(${r(a.x + last[0])},${r(a.y + last[1])})`;
      const head = a.type === "line" ? "—" : a.startArrowhead && a.endArrowhead ? "↔" : "→";
      lines.push(`- ${a.type} ${a.id}: ${from} ${head} ${to}${label ? `  label ${oneLine(label)}` : ""}${style(a)}`);
    }
  }
  if (other.length) {
    const counts = {};
    for (const e of other) counts[e.type] = (counts[e.type] || 0) + 1;
    lines.push("", `## Other`, `- ${Object.entries(counts).map(([t, n]) => `${t} ×${n}`).join(", ")} (freehand/images: look at the .png snapshot)`);
  }
  if (data.pending?.length) {
    lines.push("", `## Pending (${data.pending.length} queued, not yet applied — the board must be open in the browser)`);
    if (data.pendingError) lines.push(`- ⚠ last attempt failed: ${data.pendingError}`);
  }
  const png = abs.replace(/\.excalidraw$/, ".png");
  if (fs.existsSync(png)) lines.push("", `Snapshot: ${rel(png)}`);
  lines.push(`Open: ${boardUrl(abs)}`);
  return lines.join("\n");
}

// ------------------------------------------------------------------ create

function emptyBoard() {
  return JSON.stringify({
    type: "excalidraw",
    version: 2,
    source: "genie-layer-sim/whiteboard",
    elements: [],
    appState: { viewBackgroundColor: "#ffffff", gridSize: 20 },
    files: {},
  }, null, 2) + "\n";
}

function newBoard(arg, { quiet = false } = {}) {
  const abs = resolveBoard(arg);
  if (fs.existsSync(abs)) die(`${rel(abs)} already exists`);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, emptyBoard());
  if (!quiet) console.log(`created ${rel(abs)}\nopen    ${boardUrl(abs)}  (npm run boards must be running)`);
  return abs;
}

function newFeature(name) {
  if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) die("feature name must be kebab-case, e.g. auth-flow");
  const dir = path.join(docsDir, name);
  if (fs.existsSync(dir)) die(`${rel(dir)} already exists`);
  fs.mkdirSync(dir, { recursive: true });
  const title = name.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  for (const file of ["spec.md", "tasks.md"]) {
    const tpl = fs.readFileSync(path.join(templatesDir, file), "utf8");
    fs.writeFileSync(path.join(dir, file), tpl.replaceAll("{{feature}}", name).replaceAll("{{title}}", title));
  }
  const board = newBoard(`${name}/whiteboard`, { quiet: true });
  console.log(`created ${rel(dir)}/  (spec.md, tasks.md, whiteboard.excalidraw)\nboard   ${boardUrl(board)}`);
}

// ------------------------------------------------------------------ main

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case "list": {
    const boards = walk(docsDir);
    if (!boards.length) console.log("no boards yet — npm run board:new -- <feature>/<name>");
    for (const b of boards) {
      const n = (JSON.parse(fs.readFileSync(b, "utf8")).elements || []).filter((e) => !e.isDeleted).length;
      console.log(`${rel(b).padEnd(48)} ${String(n).padStart(4)} elements   ${boardUrl(b)}`);
    }
    break;
  }
  case "read":
    if (!args.length) die("usage: npm run board:read -- <board> [more boards]");
    console.log(args.map((a) => {
      const abs = resolveBoard(a);
      if (!fs.existsSync(abs)) die(`${rel(abs)} not found`);
      return outline(abs);
    }).join("\n\n"));
    break;
  case "new":
    newBoard(args[0]);
    break;
  case "feature":
    newFeature(args[0]);
    break;
  default:
    die("commands: list | read <board> | new <feature>/<name> | feature <name>");
}
