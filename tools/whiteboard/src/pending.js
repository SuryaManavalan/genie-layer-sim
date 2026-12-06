// Applies the agent write-queue (`pending`) of a board file to its elements.
//
// A pending item is either:
//   - an Excalidraw element *skeleton* (see docs/WHITEBOARDS.md), e.g.
//       { "type": "rectangle", "id": "api", "x": 0, "y": 0, "label": { "text": "API" } }
//       { "type": "arrow", "x": 0, "y": 0, "start": { "id": "api" }, "end": { "id": "db" } }
//   - an op:
//       { "op": "delete", "ids": ["api"] }            (also removes arrows attached to it)
//       { "op": "update", "id": "api", "text": "New label", "backgroundColor": "#ffec99" }
//
// Unlike Excalidraw's convertToExcalidrawElements on its own, arrows here may bind to
// elements that already exist on the board (not only ones in the same batch).
import { convertToExcalidrawElements, restoreElements } from "@excalidraw/excalidraw";

const PROXY = "__proxy__";
const BINDABLE = new Set(["rectangle", "ellipse", "diamond"]);

const bump = (el, props = {}) =>
  Object.assign(el, props, {
    version: (el.version || 1) + 1,
    versionNonce: Math.floor(Math.random() * 2 ** 31),
    updated: Date.now(),
  });

const boundTextOf = (byId, el) =>
  (el.boundElements || []).map((b) => byId.get(b.id)).find((t) => t && t.type === "text" && !t.isDeleted);

function applyOp(op, elements, byId) {
  if (op.op === "delete") {
    const ids = new Set(op.ids || (op.id ? [op.id] : []));
    for (const id of ids) if (!byId.has(id)) throw new Error(`delete: no element with id "${id}"`);
    // Deleting a shape also deletes the arrows/lines attached to it (and every label).
    for (const el of elements) {
      const attached = [el.startBinding?.elementId, el.endBinding?.elementId].some((x) => x && ids.has(x));
      if (attached) ids.add(el.id);
    }
    for (const el of elements) {
      if (ids.has(el.id) || (el.containerId && ids.has(el.containerId))) bump(el, { isDeleted: true });
    }
    return;
  }
  if (op.op === "update") {
    const el = byId.get(op.id);
    if (!el) throw new Error(`update: no element with id "${op.id}"`);
    const { op: _op, id: _id, text, ...props } = op;
    if (Object.keys(props).length) bump(el, props);
    if (text !== undefined) {
      const target = el.type === "text" ? el : boundTextOf(byId, el);
      if (!target) throw new Error(`update: element "${op.id}" has no text to change`);
      bump(target, { text, originalText: text });
    }
    return;
  }
  throw new Error(`unknown op "${op.op}"`);
}

// --- arrow geometry -------------------------------------------------------------
// Excalidraw's skeleton API binds arrows to shapes but does not reshape them, so an arrow
// given only { start: {id}, end: {id} } would keep its default size. We route it ourselves:
// a straight line between the two shapes' centres, clipped to each shape's outline.
const GAP = 6;
const DEFAULT_SIZE = 100;

function boxOf(el) {
  const w = el.width ?? DEFAULT_SIZE;
  const h = el.height ?? DEFAULT_SIZE;
  return { type: el.type, cx: el.x + w / 2, cy: el.y + h / 2, hw: w / 2, hh: h / 2 };
}

// Distance factor t along direction (dx,dy) from a shape's centre to its outline.
function outlineT(box, dx, dy) {
  const ax = Math.abs(dx) / box.hw;
  const ay = Math.abs(dy) / box.hh;
  if (box.type === "ellipse") return 1 / Math.hypot(ax, ay);
  if (box.type === "diamond") return 1 / (ax + ay);
  return 1 / Math.max(ax, ay);
}

function routeArrow(s, boxes) {
  const from = s.start?.id && boxes.get(s.start.id);
  const to = s.end?.id && boxes.get(s.end.id);
  if (!from && !to) return;
  const lastPt = s.points?.[s.points.length - 1] ?? [s.width ?? DEFAULT_SIZE, s.height ?? 0];
  const p0 = from ? [from.cx, from.cy] : [s.x, s.y];
  const p1 = to ? [to.cx, to.cy] : [s.x + lastPt[0], s.y + lastPt[1]];
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  if (from) {
    const t = outlineT(from, dx, dy);
    p0[0] = from.cx + dx * t + ux * GAP;
    p0[1] = from.cy + dy * t + uy * GAP;
  }
  if (to) {
    const t = outlineT(to, dx, dy);
    p1[0] = to.cx - dx * t - ux * GAP;
    p1[1] = to.cy - dy * t - uy * GAP;
  }
  Object.assign(s, {
    x: p0[0],
    y: p0[1],
    width: Math.abs(p1[0] - p0[0]),
    height: Math.abs(p1[1] - p0[1]),
    points: [[0, 0], [p1[0] - p0[0], p1[1] - p0[1]]],
  });
}

function convertSkeletons(skeletons, elements, byId) {
  // Avoid id clashes with the existing board.
  const renamed = new Map();
  for (const s of skeletons) {
    if (s.type !== "arrow" && s.id && byId.has(s.id)) {
      const fresh = `${s.id}_${Math.random().toString(36).slice(2, 6)}`;
      renamed.set(s.id, fresh);
      s.id = fresh;
    }
  }
  for (const s of skeletons) if ((s.type === "frame" || s.type === "magicframe") && !s.id) s.id = `frame_${Math.random().toString(36).slice(2, 8)}`;
  const batchIds = new Set(skeletons.map((s) => s.id).filter(Boolean));

  const boxes = new Map();
  for (const el of elements) if (BINDABLE.has(el.type) && !el.isDeleted) boxes.set(el.id, boxOf(el));
  for (const s of skeletons) if (BINDABLE.has(s.type) && s.id) boxes.set(s.id, boxOf(s));
  for (const s of skeletons) {
    if (s.type !== "arrow") continue;
    for (const end of [s.start, s.end]) if (end?.id && renamed.has(end.id)) end.id = renamed.get(end.id);
    routeArrow(s, boxes);
  }

  // Arrows that point at existing elements: stand in a same-geometry proxy so Excalidraw
  // computes the arrow geometry and binding, then retarget the binding to the real element.
  const proxies = new Map();
  for (const s of skeletons) {
    if (s.type !== "arrow") continue;
    for (const end of [s.start, s.end]) {
      if (!end?.id) continue;
      if (renamed.has(end.id) && !batchIds.has(end.id)) end.id = renamed.get(end.id);
      if (batchIds.has(end.id)) continue;
      const target = byId.get(end.id);
      if (!target || target.isDeleted) throw new Error(`arrow${s.id ? ` "${s.id}"` : ""} points at unknown id "${end.id}"`);
      if (!BINDABLE.has(target.type)) throw new Error(`arrows can only attach to rectangle/ellipse/diamond ("${end.id}" is ${target.type})`);
      const proxyId = PROXY + target.id;
      if (!proxies.has(proxyId)) {
        const { x, y, width, height, angle } = target;
        proxies.set(proxyId, { type: target.type, id: proxyId, x, y, width, height, angle });
      }
      end.id = proxyId;
    }
  }

  const converted = convertToExcalidrawElements([...proxies.values(), ...skeletons], { regenerateIds: false });
  const out = [];
  for (const el of converted) {
    if (el.id.startsWith(PROXY)) {
      const real = byId.get(el.id.slice(PROXY.length));
      const arrows = (el.boundElements || []).filter((b) => b.type === "arrow");
      bump(real, { boundElements: [...(real.boundElements || []), ...arrows] });
      continue;
    }
    for (const key of ["startBinding", "endBinding"]) {
      const b = el[key];
      if (b?.elementId?.startsWith(PROXY)) el[key] = { ...b, elementId: b.elementId.slice(PROXY.length) };
    }
    out.push(el);
  }
  fitFrames(skeletons, out);
  return out;
}

// Excalidraw pulls every arrow bound to a frame child into the frame, which stretches the
// frame and clips arrows coming from outside. Keep frames to exactly the listed children.
const FRAME_PAD = 30;
function fitFrames(skeletons, out) {
  for (const spec of skeletons) {
    if (spec.type !== "frame" && spec.type !== "magicframe") continue;
    const frame = out.find((e) => e.id === spec.id);
    if (!frame) continue;
    const members = new Set(spec.children);
    const inside = (e) => members.has(e.id) || (e.containerId && members.has(e.containerId));
    const kept = [];
    for (const e of out) {
      if (e.frameId !== frame.id) continue;
      if (inside(e)) kept.push(e);
      else e.frameId = null;
    }
    if (!kept.length) continue;
    const x0 = Math.min(...kept.map((e) => e.x));
    const y0 = Math.min(...kept.map((e) => e.y));
    const x1 = Math.max(...kept.map((e) => e.x + e.width));
    const y1 = Math.max(...kept.map((e) => e.y + e.height));
    Object.assign(frame, { x: x0 - FRAME_PAD, y: y0 - FRAME_PAD, width: x1 - x0 + 2 * FRAME_PAD, height: y1 - y0 + 2 * FRAME_PAD });
  }
}

/** Returns { elements, applied } — throws with a readable message if the queue is invalid. */
export function applyPending(elements, pending) {
  if (!Array.isArray(pending) || pending.length === 0) return { elements, applied: 0 };
  const work = elements.map((e) => ({ ...e }));
  const byId = new Map(work.map((e) => [e.id, e]));
  const skeletons = [];
  for (const item of structuredClone(pending)) {
    if (item.op) applyOp(item, work, byId);
    else skeletons.push(item);
  }
  const added = skeletons.length ? convertSkeletons(skeletons, work, byId) : [];
  const next = restoreElements([...work, ...added], null, { refreshDimensions: true, repairBindings: true });
  return { elements: next, applied: pending.length };
}
