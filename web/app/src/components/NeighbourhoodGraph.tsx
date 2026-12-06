import {
  explorerSubgraph,
  type GrappleMapDb,
  getPosition,
  getTransition,
  type PositionId,
  type Step,
  type TransitionId,
} from "@grapplemap/data";
import { type KeyboardEvent, useEffect, useMemo, useRef } from "react";
import { bounds, forceLayout, type Point } from "../lib/forceLayout.ts";
import { moveName, positionName } from "../lib/names.ts";
import styles from "./graph.module.css";

/** Edge colours: the performer's player colour (red = top, blue = bottom), grey for neither. */
export const EDGE_COLORS = { top: "#c62828", bottom: "#1f4fd8", none: "#333" } as const;

function edgeColor(db: GrappleMapDb, transition: TransitionId): keyof typeof EDGE_COLORS {
  const t = getTransition(db, transition);
  return t.top ? "top" : t.bottom ? "bottom" : "none";
}

function shortLines(db: GrappleMapDb, node: PositionId): string[] {
  const n = getPosition(db, node);
  const lines = n.name === null ? [positionName(db, node)] : n.name_lines;
  return lines.slice(0, 2).map((l) => (l.length > 24 ? `${l.slice(0, 23)}…` : l));
}

const NODE_R = 9;
const FOCUS_R = 16;

/**
 * The map around some positions (`explorerSubgraph`): the first is the focus (large, green), the
 * others are highlighted; with `expand`, their neighbours too. Tap a node to go there, a line to
 * play the move. The layout keeps positions that stay on screen where they were.
 */
export function NeighbourhoodGraph({
  db,
  positions,
  expand,
  onNode,
  onEdge,
  activeTransition,
}: {
  db: GrappleMapDb;
  positions: readonly PositionId[];
  expand: boolean;
  onNode: (n: PositionId) => void;
  onEdge: (s: Step) => void;
  activeTransition: TransitionId | null;
}) {
  const graph = useMemo(() => explorerSubgraph(db, positions, { expand }), [db, positions, expand]);
  const previous = useRef(new Map<PositionId, Point>());
  const layout = useMemo(
    () => forceLayout(graph.nodes, graph.edges, { initial: previous.current, linkDistance: 110 }),
    [graph],
  );
  useEffect(() => {
    previous.current = layout;
  }, [layout]);
  const box = bounds(layout.values(), 70, 520, 360);
  const focus = positions[0];
  const selected = new Set(positions);
  const key = (e: KeyboardEvent, f: () => void) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      f();
    }
  };

  return (
    <svg
      className={styles.graph}
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      preserveAspectRatio="xMidYMid meet"
      style={{ aspectRatio: `${box.width} / ${box.height}` }}
      aria-labelledby="map-graph-title"
      data-testid="map-graph"
    >
      <title id="map-graph-title">Map of the positions around here</title>
      <defs>
        {Object.entries(EDGE_COLORS).map(([k, c]) => (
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
              className={styles.edge}
              role="button"
              tabIndex={0}
              aria-label={`Play move: ${name}`}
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
                stroke={EDGE_COLORS[c]}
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
              className={styles.node}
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
              <text className={styles.nodeLabel} y={(isFocus ? FOCUS_R : NODE_R) + 14} textAnchor="middle">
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
