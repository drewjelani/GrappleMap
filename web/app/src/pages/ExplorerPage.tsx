import {
  displayName,
  explorerSubgraph,
  type GrappleMapDb,
  getNode,
  getTransition,
  nameLines,
  neighbours,
  type Step,
  type View,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ViewControls } from "../components/ViewControls.tsx";
import { useDb } from "../db.tsx";
import { bounds, forceLayout, type Point } from "../lib/forceLayout.ts";
import {
  type ExplorerState,
  formatComposerQuery,
  formatExplorerQuery,
  formatSearchQuery,
  parseExplorerQuery,
  positionQuery,
} from "../lib/urls.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import page from "./pages.module.css";

const COLORS = { top: "#c62828", bottom: "#1f4fd8", none: "#333" } as const;

function edgeColor(db: GrappleMapDb, transition: number): keyof typeof COLORS {
  const p = getTransition(db, transition).properties;
  return p.includes("top") ? "top" : p.includes("bottom") ? "bottom" : "none";
}

function shortLines(db: GrappleMapDb, node: number): string[] {
  const n = getNode(db, node);
  if (n.name === null) return [`p${node}`];
  return nameLines(n.name)
    .slice(0, 2)
    .map((l) => (l.length > 24 ? `${l.slice(0, 23)}…` : l));
}

/** The step to animate when moving from `from` to an adjacent `to` (null if there is no forward move). */
function stepBetween(db: GrappleMapDb, from: number, to: number): Step | null {
  return neighbours(db, from).find((x) => x.node === to && x.direction === "out")?.step ?? null;
}

const NODE_R = 9;
const FOCUS_R = 16;

function Graph({
  db,
  state,
  expand,
  onNode,
  onEdge,
  activeTransition,
}: {
  db: GrappleMapDb;
  state: ExplorerState;
  expand: boolean;
  onNode: (n: number) => void;
  onEdge: (s: Step) => void;
  activeTransition: number | null;
}) {
  const graph = useMemo(() => explorerSubgraph(db, state.nodes, { expand }), [db, state.nodes, expand]);
  const previous = useRef(new Map<number, Point>());
  const layout = useMemo(
    () => forceLayout(graph.nodes, graph.edges, { initial: previous.current, linkDistance: 110 }),
    [graph],
  );
  useEffect(() => {
    previous.current = layout;
  }, [layout]);
  const box = bounds(layout.values(), 70, 520, 360);
  const focus = state.nodes[0];
  const selected = new Set(state.nodes);
  const key = (e: KeyboardEvent, f: () => void) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      f();
    }
  };

  return (
    <svg
      className={page.graph}
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      preserveAspectRatio="xMidYMid meet"
      style={{ aspectRatio: `${box.width} / ${box.height}` }}
      aria-labelledby="explorer-graph-title"
      data-testid="explorer-graph"
    >
      <title id="explorer-graph-title">Neighbourhood graph</title>
      <defs>
        {Object.entries(COLORS).map(([k, c]) => (
          <marker
            key={k}
            id={`arrow-${k}`}
            viewBox="0 -5 10 10"
            refX="10"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
            fill={c}
          >
            <path d="M0,-4L10,0L0,4" />
          </marker>
        ))}
      </defs>
      <g>
        {graph.edges.map((e) => {
          const a = layout.get(e.from) as Point;
          const b = layout.get(e.to) as Point;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1;
          const ra = (e.from === focus ? FOCUS_R : NODE_R) + 2;
          const rb = (e.to === focus ? FOCUS_R : NODE_R) + 3;
          const c = edgeColor(db, e.transition);
          const x1 = a.x + (dx / d) * ra;
          const y1 = a.y + (dy / d) * ra;
          const x2 = b.x - (dx / d) * rb;
          const y2 = b.y - (dy / d) * rb;
          const name = displayName(getTransition(db, e.transition));
          const play = () => onEdge({ transition: e.transition, reverse: false });
          return (
            // biome-ignore lint/a11y/useSemanticElements: SVG has no <button>
            <g
              key={e.transition}
              className={page.edge}
              role="button"
              tabIndex={0}
              aria-label={`Play transition: ${name}`}
              data-transition={e.transition}
              onClick={play}
              onKeyDown={(ev) => key(ev, play)}
            >
              <title>{`${name} (t${e.transition})`}</title>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={COLORS[c]}
                strokeWidth={activeTransition === e.transition ? 4 : 1.5}
                markerEnd={`url(#arrow-${c})`}
              />
            </g>
          );
        })}
      </g>
      <g>
        {graph.nodes.map((n) => {
          const p = layout.get(n) as Point;
          const isFocus = n === focus;
          const lines = shortLines(db, n);
          const go = () => onNode(n);
          return (
            // biome-ignore lint/a11y/useSemanticElements: SVG has no <button>
            <g
              key={n}
              className={page.node}
              transform={`translate(${p.x},${p.y})`}
              role="button"
              tabIndex={0}
              aria-label={`Go to ${displayName(getNode(db, n))}`}
              aria-current={isFocus ? "true" : undefined}
              data-node={n}
              onClick={go}
              onKeyDown={(ev) => key(ev, go)}
            >
              <title>{`${displayName(getNode(db, n))} (p${n})`}</title>
              <circle
                r={isFocus ? FOCUS_R : NODE_R}
                fill={isFocus ? "#9be39b" : selected.has(n) ? "#dce6ff" : "#fff"}
                stroke="#333"
                strokeWidth={isFocus ? 2 : 1.25}
              />
              <text className={page.nodeLabel} y={(isFocus ? FOCUS_R : NODE_R) + 14} textAnchor="middle">
                {lines.map((l, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines of a fixed label
                  <tspan key={i} x={0} dy={i === 0 ? 0 : 14}>
                    {l}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

function Player({ db, focus, step, view }: { db: GrappleMapDb; focus: number; step: Step | null; view: View }) {
  return step ? (
    <GrappleMapPlayer db={db} transition={step.transition} reverse={step.reverse} view={view} />
  ) : (
    <GrappleMapPlayer db={db} position={focus} view={view} />
  );
}

export default function ExplorerPage() {
  const db = useDb();
  const [state, setState] = useQueryState(parseExplorerQuery, formatExplorerQuery);
  const nodes = state.nodes.filter((n) => db.nodes[n] !== undefined);
  const [expand, setExpand] = useState(() => nodes.length <= 5);
  const [step, setStep] = useState<Step | null>(null);

  // No positions in the URL: start at a random one, like the legacy explorer.
  const missing = nodes.length === 0;
  useEffect(() => {
    if (missing) setState({ nodes: [Math.floor(Math.random() * db.nodes.length)], view: state.view });
  }, [missing, db, setState, state.view]);
  if (missing) return null;

  const focus = nodes[0] as number;
  const valid: ExplorerState = { nodes, view: state.view };
  const moveTo = (n: number) => {
    if (n === focus) return;
    setStep(stepBetween(db, focus, n));
    setState({ nodes: [n, ...nodes.filter((x) => x !== n)], view: state.view }, { push: true });
  };
  const focusNode = getNode(db, focus);
  const vq = positionQuery(state.view);
  const outgoing = neighbours(db, focus).filter((x) => x.direction === "out");

  return (
    <div className={page.explorer} data-ready="true" data-focus={focus}>
      <div className={`${page.mediumPlayer} ${page.explorerPlayer}`} data-testid="explorer-player">
        <Player db={db} focus={focus} step={step} view={state.view} />
      </div>
      <div className={page.explorerGraphPane}>
        <Graph
          db={db}
          state={valid}
          expand={expand}
          onNode={moveTo}
          onEdge={setStep}
          activeTransition={step?.transition ?? null}
        />
        <div className={page.toolbar}>
          <label>
            <input type="checkbox" checked={expand} onChange={(e) => setExpand(e.target.checked)} /> Show neighbours
          </label>
          <button
            type="button"
            disabled={nodes.length === 1}
            onClick={() => setState({ nodes: [focus], view: state.view }, { push: true })}
          >
            Only this position
          </button>
          <span className={page.muted}>
            <span style={{ color: COLORS.top }}>■</span> top move <span style={{ color: COLORS.bottom }}>■</span> bottom
            move
          </span>
        </div>
      </div>

      <aside className={page.explorerSide}>
        <ViewControls view={state.view} onChange={(view) => setState({ ...valid, view })} />
        <h1 className={page.explorerTitle} data-testid="explorer-focus">
          {step ? (
            <>
              {displayName(getTransition(db, step.transition))}{" "}
              <button type="button" onClick={() => setStep(null)}>
                Show position
              </button>
            </>
          ) : (
            displayName(focusNode)
          )}
        </h1>
        <p className={page.links}>
          <Link to={`/position/${focus}${vq}`}>Position page</Link>
          <Link to={`/composer/${formatComposerQuery({ kind: "position", node: focus }, state.view)}`}>Composer</Link>
          <Link
            to={`/${formatSearchQuery({ tags: focusNode.tags.map((tag) => ({ tag, include: true })), text: "", view: state.view, positionPage: 0, transitionPage: 0 })}`}
          >
            Search similar
          </Link>
        </p>
        <h2 className={page.small}>Moves from here</h2>
        <ul className={page.choices} data-testid="explorer-moves">
          {outgoing.map((x) => (
            <li key={`${x.step.transition}${x.step.reverse}`}>
              <button type="button" className={page.choice} onClick={() => moveTo(x.node)} disabled={x.node === focus}>
                <span>{displayName(getTransition(db, x.step.transition))}</span>
                <span className={page.choiceSub}>↳ {displayName(getNode(db, x.node))}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
