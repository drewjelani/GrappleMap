import {
  explorerSubgraph,
  type GrappleMapDb,
  getPosition,
  getTransition,
  neighbours,
  type PositionId,
  redRoles,
  type Step,
  stepFrom,
  stepTo,
  type TransitionId,
  type View,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router";
import components from "../components/components.module.css";
import { PerformerGroups } from "../components/PerformerGroups.tsx";
import { PlayerFrame } from "../components/PlayerFrame.tsx";
import { useDb } from "../db.tsx";
import { bounds, forceLayout, type Point } from "../lib/forceLayout.ts";
import { lastPosition, rememberPosition } from "../lib/lastPosition.ts";
import { moveName, positionName, startingPoints } from "../lib/names.ts";
import {
  composerPath,
  type ExplorerState,
  formatExplorerQuery,
  formatSearchQuery,
  movePath,
  parseExplorerQuery,
  positionPath,
  resolveLegacyPositions,
} from "../lib/urls.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import page from "./pages.module.css";

const COLORS = { top: "#c62828", bottom: "#1f4fd8", none: "#333" } as const;

function edgeColor(db: GrappleMapDb, transition: TransitionId): keyof typeof COLORS {
  const t = getTransition(db, transition);
  return t.top ? "top" : t.bottom ? "bottom" : "none";
}

function shortLines(db: GrappleMapDb, node: PositionId): string[] {
  const n = getPosition(db, node);
  const lines = n.name === null ? [positionName(db, node)] : n.name_lines;
  return lines.slice(0, 2).map((l) => (l.length > 24 ? `${l.slice(0, 23)}…` : l));
}

/** The step to animate when moving from `from` to an adjacent `to` (null if there is no forward move). */
function stepBetween(db: GrappleMapDb, from: PositionId, to: PositionId): Step | null {
  return neighbours(db, from).find((x) => x.position === to && x.direction === "out")?.step ?? null;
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
  onNode: (n: PositionId) => void;
  onEdge: (s: Step) => void;
  activeTransition: TransitionId | null;
}) {
  const graph = useMemo(() => explorerSubgraph(db, state.positions, { expand }), [db, state.positions, expand]);
  const previous = useRef(new Map<PositionId, Point>());
  const layout = useMemo(
    () => forceLayout(graph.nodes, graph.edges, { initial: previous.current, linkDistance: 110 }),
    [graph],
  );
  useEffect(() => {
    previous.current = layout;
  }, [layout]);
  const box = bounds(layout.values(), 70, 520, 360);
  const focus = state.positions[0];
  const selected = new Set(state.positions);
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
          const name = moveName(db, { transition: e.transition, reverse: false });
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
              <title>{name}</title>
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
              aria-label={`Go to ${positionName(db, n)}`}
              aria-current={isFocus ? "true" : undefined}
              data-node={n}
              onClick={go}
              onKeyDown={(ev) => key(ev, go)}
            >
              <title>{positionName(db, n)}</title>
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

/** No position in the URL and none viewed before: let the user pick where to start. */
function StartPicker({ db, view }: { db: GrappleMapDb; view: View }) {
  return (
    <section className={page.picker} data-ready="true" data-testid="explorer-picker">
      <h1 className={page.positionTitle}>Explore</h1>
      <p>Pick a starting position, then move around the map of positions and the moves between them.</p>
      <ul className={page.startList}>
        {startingPoints(db).map((s) => (
          <li key={s.position}>
            <Link to={`/explorer/${formatExplorerQuery({ positions: [s.position], view })}`}>
              <b>{s.label}</b>
              <span className={page.muted}>{positionName(db, s.position)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className={page.muted}>
        Or <Link to="/">search</Link> for a position and choose “Explore around here”.
      </p>
    </section>
  );
}

export default function ExplorerPage() {
  const db = useDb();
  const { pathname } = useLocation();
  const [state, setState] = useQueryState(parseExplorerQuery, formatExplorerQuery);
  const nodes = state.positions.filter((n) => db.position(n) !== undefined);
  const legacy = resolveLegacyPositions(db, state.legacy);
  const [expand, setExpand] = useState(() => nodes.length + legacy.length <= 5);
  const [step, setStep] = useState<Step | null>(null);
  const focus = nodes[0];
  useEffect(() => {
    if (focus) rememberPosition(focus);
  }, [focus]);

  // No positions in the URL: start where the user last was (never at random), or let them pick.
  const missing = nodes.length === 0 && legacy.length === 0;
  const [last] = useState(() => {
    const id = lastPosition();
    return id !== null && db.position(id) ? id : null;
  });
  // Old index-based link ("?600,601"): redirect to the ids.
  if (state.legacy.length > 0 && legacy.length > 0)
    return (
      <Navigate
        replace
        to={{
          pathname,
          search: formatExplorerQuery({ positions: [...new Set([...legacy, ...nodes])], view: state.view }),
        }}
      />
    );
  if (missing && last)
    return <Navigate replace to={{ pathname, search: formatExplorerQuery({ positions: [last], view: state.view }) }} />;
  if (!focus) return <StartPicker db={db} view={state.view} />;

  const valid: ExplorerState = { positions: nodes, view: state.view };
  const moveTo = (n: PositionId) => {
    if (n === focus) return;
    setStep(stepBetween(db, focus, n));
    setState({ positions: [n, ...nodes.filter((x) => x !== n)], legacy: [], view: state.view }, { push: true });
  };
  const focusNode = getPosition(db, focus);
  const outgoing = neighbours(db, focus).filter((x) => x.direction === "out");

  return (
    <div className={page.explorer} data-ready="true" data-focus={focus}>
      <div className={page.explorerPlayer}>
        <PlayerFrame
          view={state.view}
          onView={(view) => setState({ ...valid, legacy: [], view })}
          roles={step ? redRoles(db, [step]) : ["top"]}
          label={step ? `${moveName(db, step)}, animated` : positionName(db, focus)}
          testId="explorer-player"
        >
          {(f) =>
            step ? (
              <GrappleMapPlayer db={db} transition={step.transition} reverse={step.reverse} view={state.view} {...f} />
            ) : (
              <GrappleMapPlayer db={db} position={focus} view={state.view} {...f} />
            )
          }
        </PlayerFrame>
      </div>
      <div className={page.explorerGraphPane}>
        <p className={page.hint}>Tap a dot to move there · tap a line to watch the move.</p>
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
            onClick={() => setState({ positions: [focus], legacy: [], view: state.view }, { push: true })}
          >
            Only this position
          </button>
          <span className={page.muted}>
            Lines: <span style={{ color: COLORS.top }}>■</span> top's move (red){" "}
            <span style={{ color: COLORS.bottom }}>■</span> bottom's move (blue)
          </span>
        </div>
      </div>

      <aside className={page.explorerSide}>
        <h1 className={page.explorerTitle} data-testid="explorer-focus">
          {step ? (
            <>
              <Link to={movePath(step, state.view)}>{moveName(db, step)}</Link>{" "}
              <button type="button" onClick={() => setStep(null)}>
                Show position
              </button>
            </>
          ) : (
            positionName(db, focus)
          )}
        </h1>
        <p className={page.links}>
          <Link to={positionPath(focus, state.view)}>Position page</Link>
          <Link to={composerPath({ kind: "position", position: focus }, state.view)}>Start a drill here</Link>
          {focusNode.tags.length > 0 && (
            <Link
              to={`/${formatSearchQuery({ tags: focusNode.tags.map((tag) => ({ tag, include: true })), text: "", view: state.view, positionPage: 0, transitionPage: 0 })}`}
            >
              Similar positions
            </Link>
          )}
        </p>
        <h2 className={page.small}>Moves from here</h2>
        <PerformerGroups
          db={db}
          steps={outgoing.map((x) => x.step)}
          testId="explorer-moves"
          empty={
            <div className={page.muted} data-testid="explorer-moves-empty">
              <p>No recorded moves from here.</p>
              {focusNode.incoming.length > 0 && (
                <p>
                  Ways in:{" "}
                  {focusNode.incoming.slice(0, 5).map((s, i) => {
                    const from = stepFrom(db, s).position;
                    return (
                      <span key={`${s.transition}${s.reverse}`}>
                        {i > 0 && " · "}
                        <button type="button" className={components.linkButton} onClick={() => moveTo(from)}>
                          {positionName(db, from)}
                        </button>
                      </span>
                    );
                  })}
                </p>
              )}
            </div>
          }
        >
          {(steps) => (
            <ul className={page.choices}>
              {steps.map((s) => {
                const to = stepTo(db, s).position;
                return (
                  <li key={`${s.transition}${s.reverse}`}>
                    <button type="button" className={page.choice} onClick={() => moveTo(to)} disabled={to === focus}>
                      <span>{moveName(db, s)}</span>
                      <span className={page.choiceSub}>→ {positionName(db, to)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </PerformerGroups>
      </aside>
    </div>
  );
}
