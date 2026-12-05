import {
  DEFAULT_VIEW,
  displayName,
  type GrappleMapDb,
  loadGrappleMap,
  mirrorViewX,
  type Position,
  parseViewCode,
  rotateViewLeft,
  rotateViewRight,
  type Transition,
  type View,
  viewCode,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { useEffect, useState } from "react";

/** `id` is a stable id, or a legacy index (old ?t=123 links), resolved once the data is loaded. */
type Selection = { kind: "transition" | "position"; id: string };

/** URL state: ?t=<transition id> or ?p=<position id> (or legacy indices), plus &v=e (view code). */
function readUrl(): { sel: Selection; view: View } {
  const q = new URLSearchParams(window.location.search);
  const view = parseViewCode(q.get("v") ?? "") ?? DEFAULT_VIEW;
  const p = q.get("p");
  if (p !== null) return { sel: { kind: "position", id: p }, view };
  return { sel: { kind: "transition", id: q.get("t") ?? "0" }, view };
}

/** The selected item, resolving legacy indices; falls back to the first item. */
function resolve(db: GrappleMapDb, sel: Selection): Position | Transition {
  const legacy = /^\d+$/.test(sel.id) ? Number(sel.id) : -1;
  if (sel.kind === "position") return db.position(sel.id) ?? db.legacyPosition(legacy) ?? (db.positions[0] as Position);
  return db.transition(sel.id) ?? db.legacyTransition(legacy) ?? (db.transitions[0] as Transition);
}

function writeUrl(sel: Selection, view: View) {
  const q = new URLSearchParams();
  q.set(sel.kind === "transition" ? "t" : "p", sel.id);
  q.set("v", viewCode(view));
  window.history.replaceState(null, "", `?${q}`);
}

export function App() {
  const [db, setDb] = useState<GrappleMapDb | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [{ sel, view }, setState] = useState(readUrl);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    loadGrappleMap(new URL("data/v2/index.json", document.baseURI)).then(setDb, (e: unknown) => setError(String(e)));
  }, []);

  const item = db ? resolve(db, sel) : null;
  useEffect(() => writeUrl(item ? { kind: sel.kind, id: item.id } : sel, view), [item, sel, view]);

  if (error) return <p role="alert">Failed to load data: {error}</p>;
  if (!db || !item) return <p>Loading…</p>;

  const list: readonly (Position | Transition)[] = sel.kind === "transition" ? db.transitions : db.positions;
  const random = () => (list[Math.floor(Math.random() * list.length)] as Position | Transition).id;
  const setSel = (s: Selection) => setState((x) => ({ ...x, sel: s }));
  const setView = (v: View) => setState((x) => ({ ...x, view: v }));

  return (
    <div className="app" data-ready="true">
      <div className="controls">
        <select
          aria-label="kind"
          value={sel.kind}
          onChange={(e) => setSel({ kind: e.target.value === "position" ? "position" : "transition", id: "0" })}
        >
          <option value="transition">Transition</option>
          <option value="position">Position</option>
        </select>
        <select aria-label="item" value={item.id} onChange={(e) => setSel({ kind: sel.kind, id: e.target.value })}>
          {list.map((x) => (
            <option key={x.id} value={x.id}>
              {x.id}: {displayName(x)}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => setSel({ kind: sel.kind, id: random() })}>
          Random
        </button>
        <button type="button" title="rotate" onClick={() => setView(rotateViewLeft(view))}>
          ↻
        </button>
        <button type="button" title="rotate" onClick={() => setView(rotateViewRight(view))}>
          ↺
        </button>
        <button type="button" title="mirror" onClick={() => setView(mirrorViewX(view))}>
          ⇄
        </button>
        {sel.kind === "transition" && (
          <>
            <button type="button" onClick={() => setPlaying(!playing)}>
              {playing ? "Pause" : "Play"}
            </button>
            <label>
              Speed{" "}
              <input
                type="range"
                min={0.25}
                max={3}
                step={0.25}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
              />
            </label>
          </>
        )}
      </div>
      <div className="title">
        {displayName(item)} <small>view {viewCode(view)}</small>
      </div>
      <div className="stage">
        {sel.kind === "transition" ? (
          <GrappleMapPlayer db={db} transition={item.id} view={view} playing={playing} speed={speed} />
        ) : (
          <GrappleMapPlayer db={db} position={item.id} view={view} />
        )}
      </div>
    </div>
  );
}
