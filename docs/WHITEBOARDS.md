# Whiteboards: reference for agents

Boards are standard Excalidraw files (`docs/**/*.excalidraw`, JSON). A local server (`npm run boards`, port 5199) shows them in the browser with two-way live sync:

- **Human edits** in the browser autosave to the file, and to a `.png` snapshot beside it.
- **Agent edits** to the file are pushed to the open browser and appear immediately (undoable with Ctrl+Z).

## Reading a board

```bash
npm run board:read -- <feature>/whiteboard      # or docs/planning, or several boards at once
```

This prints frames, shapes (id, label, position, size, colour), notes, and connections (`a "Label" → b "Label"`), plus the board's bounds and where free space starts. **Use this, not the raw JSON.** Freehand strokes and images don't come through as text, so look at the `.png` snapshot next to the board (e.g. `docs/<feature>/whiteboard.png`) when the outline mentions them or when layout matters.

## Drawing on a board: the `pending` queue

Don't hand-write Excalidraw elements. Instead, add items to a top-level `"pending"` array in the board file, and leave `elements` alone. The open editor turns them into real elements, saves, and removes them from `pending`.

```jsonc
{
  "type": "excalidraw", "version": 2, "elements": [ /* leave as is */ ], "appState": {}, "files": {},
  "pending": [
    { "type": "rectangle", "id": "api", "x": 0, "y": 0, "width": 180, "height": 80, "label": { "text": "API server" } },
    { "type": "ellipse", "id": "db", "x": 320, "y": 0, "width": 160, "height": 80, "backgroundColor": "#a5d8ff", "label": { "text": "Postgres" } },
    { "type": "arrow", "x": 0, "y": 0, "start": { "id": "api" }, "end": { "id": "db" }, "label": { "text": "SQL" } },
    { "type": "text", "x": 0, "y": 140, "text": "? do we need a cache", "strokeColor": "#e03131" },
    { "type": "frame", "name": "Backend", "children": ["api", "db"] },

    { "op": "update", "id": "client", "text": "Web client (React)", "backgroundColor": "#b2f2bb" },
    { "op": "delete", "ids": ["old-box"] }
  ]
}
```

**Skeletons** (anything without `op`) follow Excalidraw's [element skeleton API](https://docs.excalidraw.com/docs/@excalidraw/excalidraw/api/excalidraw-element-skeleton):
- Shapes: `rectangle`, `ellipse`, `diamond` need `x`, `y` (and should have `width`/`height`). Give them a readable `id` so later arrows and ops can refer to them. `label.text` puts text inside the shape.
- `text`: free-standing note (`x`, `y`, `text`).
- `arrow` / `line`: `start: {id}` / `end: {id}` attach to a shape, either **new in the same batch or already on the board**. Arrows attached at both ends are routed automatically (their `x`/`y` are ignored). An arrow with only one end attached uses `x`/`y` and `points` for the free end.
- `frame`: groups shapes into a named area. Its `children` must be ids from **the same batch**.
- Optional styling on any item: `backgroundColor`, `strokeColor`, `strokeStyle` (`"dashed"`), `fillStyle` (`"solid"`), `roundness: {"type": 3}`.

**Ops:**
- `{"op":"update","id":…, "text":…, …props}` changes the label (or a text element's text) and/or sets style properties (colours, `strokeStyle`, …). Don't move things with `x`/`y`, because labels and arrows won't follow. Delete and re-add instead, or ask the human to drag.
- `{"op":"delete","ids":[…]}` deletes shapes, their labels, **and the arrows attached to them**.

**Gotchas:**
- The board must be **open in the browser** for `pending` to apply. If `board:read` shows "Pending … not yet applied", ask the human to open it (give them the URL it prints).
- If a batch fails, nothing in it is applied; the error appears in `"pendingError"` and in `board:read`. Fix `pending` (and delete `pendingError`) to retry.
- The human may be drawing at the same time. Write the file in one go, keep batches focused, and re-read the board before editing again.
- An id that already exists on the board gets a suffix. Run `board:read` after applying to see the real ids.

## Layout and visual vocabulary

- Grid is 20px. Typical box is 160–200 × 70–80; leave ~120px between boxes and ~80px between rows. Read the bounds from `board:read` and place new things in free space (usually below or to the right), not on top of the human's drawing.
- Flow reads left → right or top → bottom.
- Shared colour meanings (use them when drawing; interpret them when distilling):

| Colour | Hex (fill) | Means |
|--------|-----------|-------|
| blue | `#a5d8ff` | data store / external system |
| green | `#b2f2bb` | decided / done |
| yellow | `#ffec99` | idea / proposal (often agent-suggested) |
| red text or stroke | `#e03131` | open question / risk |
| dashed stroke | `strokeStyle: "dashed"` | optional / later / out of scope |

When you add something the human didn't ask for, make it yellow so it stands out as a suggestion.

## Distilling a board into `spec.md`

Run `board:read` (and view the `.png`), then map:

| Board | Spec section |
|-------|--------------|
| frames, shapes | *Topology*: components table |
| arrows and their labels | *Topology*: flow steps, and *Interfaces & data* |
| green items | *Scope: In* |
| dashed items | *Scope: Out* |
| red text, `?` notes | *Open questions* / *Edge cases & risks* |

Embed the snapshot at the top of the spec (`![whiteboard](whiteboard.png)`; the template already does this).
