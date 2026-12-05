import {
  DEFAULT_VIEW,
  displayName,
  type GrappleMapDb,
  loadGrappleMap,
  mirrorViewX,
  parseViewCode,
  rotateViewLeft,
  rotateViewRight,
  type View,
  viewCode,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { useEffect, useState } from "react";

type Selection = { kind: "transition"; id: number } | { kind: "position"; id: number };

/** URL state: ?t=123 or ?p=45, plus &v=e (view code). */
function readUrl(): { sel: Selection; view: View } {
  const q = new URLSearchParams(window.location.search);
  const view = parseViewCode(q.get("v") ?? "") ?? DEFAULT_VIEW;
  const p = q.get("p");
  if (p !== null) return { sel: { kind: "position", id: Number(p) || 0 }, view };
  return { sel: { kind: "transition", id: Number(q.get("t") ?? 0) || 0 }, view };
}

function writeUrl(sel: Selection, view: View) {
  const q = new URLSearchParams();
  q.set(sel.kind === "transition" ? "t" : "p", String(sel.id));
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
    loadGrappleMap(new URL("grapplemap.json", document.baseURI)).then(setDb, (e: unknown) => setError(String(e)));
  }, []);

  useEffect(() => writeUrl(sel, view), [sel, view]);

  if (error) return <p role="alert">Failed to load data: {error}</p>;
  if (!db) return <p>Loading…</p>;

  const count = sel.kind === "transition" ? db.transitions.length : db.nodes.length;
  const id = Math.min(Math.max(sel.id, 0), count - 1);
  const item = sel.kind === "transition" ? db.transitions[id] : db.nodes[id];
  const setSel = (s: Selection) => setState((x) => ({ ...x, sel: s }));
  const setView = (v: View) => setState((x) => ({ ...x, view: v }));

  return (
    <div className="app" data-ready="true">
      <div className="controls">
        <select
          aria-label="kind"
          value={sel.kind}
          onChange={(e) => setSel({ kind: e.target.value === "position" ? "position" : "transition", id: 0 })}
        >
          <option value="transition">Transition</option>
          <option value="position">Position</option>
        </select>
        <select aria-label="item" value={id} onChange={(e) => setSel({ kind: sel.kind, id: Number(e.target.value) })}>
          {(sel.kind === "transition" ? db.transitions : db.nodes).map((x) => (
            <option key={x.id} value={x.id}>
              {x.id}: {displayName(x)}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => setSel({ kind: sel.kind, id: Math.floor(Math.random() * count) })}>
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
        {item ? displayName(item) : ""} <small>view {viewCode(view)}</small>
      </div>
      <div className="stage">
        {sel.kind === "transition" ? (
          <GrappleMapPlayer db={db} transition={id} view={view} playing={playing} speed={speed} />
        ) : (
          <GrappleMapPlayer db={db} position={id} view={view} />
        )}
      </div>
    </div>
  );
}
