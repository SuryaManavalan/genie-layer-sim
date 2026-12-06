import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Excalidraw,
  CaptureUpdateAction,
  exportToBlob,
  getSceneVersion,
  restoreElements,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { applyPending } from "./pending.js";

const SAVE_DEBOUNCE_MS = 600;
const boardPath = new URLSearchParams(location.search).get("board");

const api = {
  list: () => fetch("/api/boards").then((r) => r.json()),
  read: (p) => fetch(`/api/board?path=${encodeURIComponent(p)}`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`cannot load ${p}`)))),
  write: (p, text) => fetch(`/api/board?path=${encodeURIComponent(p)}`, { method: "PUT", body: text }),
  writePng: (p, blob) => fetch(`/api/png?path=${encodeURIComponent(p)}`, { method: "PUT", body: blob }),
};

function useBoardEvents(onChange) {
  useEffect(() => {
    const es = new EventSource("/api/events");
    es.onmessage = (e) => onChange(JSON.parse(e.data).path);
    return () => es.close();
  }, [onChange]);
}

// ---------------------------------------------------------------- board list

function BoardList() {
  const [boards, setBoards] = useState(null);
  const refresh = useCallback(() => api.list().then(setBoards), []);
  useEffect(() => void refresh(), [refresh]);
  useBoardEvents(refresh);
  return (
    <div style={{ maxWidth: 720, margin: "48px auto", padding: "0 24px" }}>
      <h1 style={{ fontWeight: 600 }}>Whiteboards</h1>
      <p style={{ color: "#555" }}>
        Every <code>.excalidraw</code> file under <code>docs/</code>. Create one with{" "}
        <code>npm run board:new -- &lt;feature&gt;/&lt;name&gt;</code>.
      </p>
      {boards === null ? <p>Loading…</p> : boards.length === 0 ? <p>No boards yet.</p> : (
        <ul style={{ lineHeight: 2 }}>
          {boards.map((b) => (
            <li key={b}><a href={`/?board=${encodeURIComponent(b)}`}>{b.replace(/^docs\//, "")}</a></li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- editor

const FONTS = ["Excalifont", "Nunito", "Lilita One", "Comic Shanns", "Liberation Sans", "Virgil", "Cascadia"];
async function waitForFonts() {
  await new Promise((r) => setTimeout(r, 0)); // let Excalidraw register its font faces
  await Promise.all(FONTS.map((f) => document.fonts.load(`20px "${f}"`).catch(() => {})));
  await document.fonts.ready;
}

function parseBoard(text) {
  const data = JSON.parse(text);
  const elements = restoreElements(data.elements || [], null, { refreshDimensions: true, repairBindings: true });
  return { data, elements };
}

function Editor({ path }) {
  const [status, setStatus] = useState("loading…");
  const apiRef = useRef(null);
  const st = useRef({ ready: false, lastText: null, lastVersion: -1, timer: null, pending: [], pendingError: null, extra: {} });

  // Turn a file's text into scene elements, materialising any agent-queued `pending` items.
  const load = useCallback((text) => {
    const { data, elements } = parseBoard(text);
    let next = elements;
    let applied = 0;
    st.current.pending = [];
    st.current.pendingError = null;
    try {
      ({ elements: next, applied } = applyPending(elements, data.pending));
    } catch (err) {
      st.current.pending = data.pending;
      st.current.pendingError = String(err.message || err);
    }
    const { type, version, source, elements: _e, appState: _a, files: _f, pending: _p, pendingError: _pe, ...extra } = data;
    st.current.extra = extra;
    return { data, elements: next, applied };
  }, []);

  const save = useCallback(async (elements, appState, files) => {
    const s = st.current;
    const scene = JSON.parse(serializeAsJSON(elements, appState, files, "local"));
    const out = { ...scene, source: "genie-layer-sim/whiteboard", ...s.extra };
    if (s.pending?.length) Object.assign(out, { pending: s.pending, pendingError: s.pendingError });
    const text = JSON.stringify(out, null, 2) + "\n";
    if (text === s.lastText) return;
    s.lastText = text;
    setStatus("saving…");
    await api.write(path, text);
    // PNG snapshot next to the board: embeddable in markdown, viewable by agents.
    const live = elements.filter((e) => !e.isDeleted);
    if (live.length) {
      const blob = await exportToBlob({
        elements: live,
        appState: { ...appState, exportBackground: true, exportWithDarkMode: false },
        files,
        mimeType: "image/png",
        exportPadding: 24,
      });
      await api.writePng(path.replace(/\.excalidraw$/, ".png"), blob);
    }
    setStatus(s.pendingError ? `⚠ pending not applied: ${s.pendingError}` : `saved ${new Date().toLocaleTimeString()}`);
  }, [path]);

  const scheduleSave = useCallback(() => {
    clearTimeout(st.current.timer);
    st.current.timer = setTimeout(() => {
      const a = apiRef.current;
      if (a) save(a.getSceneElementsIncludingDeleted(), a.getAppState(), a.getFiles());
    }, SAVE_DEBOUNCE_MS);
  }, [save]);

  // Initial load: mount the editor first, wait for its fonts, then measure + load the board.
  // (Text measured before the hand-drawn font is ready comes out too narrow and gets clipped.)
  const onApi = useCallback(async (a) => {
    if (!a || apiRef.current) return;
    apiRef.current = a;
    try {
      await waitForFonts();
      const text = await api.read(path);
      const { data, elements, applied } = load(text);
      if (data.files) a.addFiles(Object.values(data.files));
      st.current.lastText = applied || st.current.pendingError ? null : text;
      st.current.lastVersion = getSceneVersion(elements);
      a.updateScene({ elements, appState: data.appState || {}, captureUpdate: CaptureUpdateAction.NEVER });
      st.current.ready = true;
      a.scrollToContent(undefined, { fitToViewport: elements.length > 0, viewportZoomFactor: 0.8, animate: false });
      if (applied || st.current.pendingError) scheduleSave(); // persist results (or the error) for the agent
      setStatus(st.current.pendingError ? `⚠ pending not applied: ${st.current.pendingError}` : applied ? `applied ${applied} agent change(s)` : "up to date");
    } catch (err) {
      setStatus(`⚠ ${err.message}`);
    }
  }, [path, load, scheduleSave]);

  // Agent (or anything else) changed the file on disk → bring it into the canvas.
  const onDiskChange = useCallback((changed) => {
    if (changed !== path || !st.current.ready) return;
    api.read(path).then((text) => {
      if (text === st.current.lastText) return;
      clearTimeout(st.current.timer);
      const { data, elements, applied } = load(text);
      if (data.files) apiRef.current.addFiles(Object.values(data.files));
      apiRef.current.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      st.current.lastText = applied || st.current.pendingError ? null : text;
      st.current.lastVersion = getSceneVersion(elements);
      if (applied || st.current.pendingError) scheduleSave(); // persist results (or the error) for the agent
      setStatus(st.current.pendingError ? `⚠ pending not applied: ${st.current.pendingError}` : `reloaded from disk${applied ? ` (+${applied} agent change(s))` : ""}`);
    });
  }, [path, load, scheduleSave]);
  useBoardEvents(onDiskChange);

  const onChange = useCallback((elements) => {
    if (!st.current.ready) return; // never save before the board has loaded
    const v = getSceneVersion(elements);
    if (v === st.current.lastVersion) return; // scroll/zoom/selection only
    st.current.lastVersion = v;
    scheduleSave();
  }, [scheduleSave]);

  return (
    <Excalidraw
      excalidrawAPI={onApi}
      onChange={onChange}
      name={path}
      renderTopRightUI={() => (
        <div style={{ fontSize: 12, padding: "6px 10px", background: "#f1f3f5", borderRadius: 6, whiteSpace: "nowrap", maxWidth: 420, overflow: "hidden", textOverflow: "ellipsis" }}>
          <a href="/" style={{ color: "#555", marginRight: 8 }}>boards</a>
          <b>{path.replace(/^docs\//, "")}</b> · {status}
        </div>
      )}
    />
  );
}

createRoot(document.getElementById("root")).render(
  <div style={{ height: "100vh" }}>{boardPath ? <Editor path={boardPath} /> : <BoardList />}</div>,
);
