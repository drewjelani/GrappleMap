import { describe, expect, it } from "vitest";
import { bounds, forceLayout } from "../src/lib/forceLayout.ts";

const nodes = [0, 1, 2, 3, 4, 5];
const edges = [
  { from: 0, to: 1 },
  { from: 0, to: 2 },
  { from: 0, to: 3 },
  { from: 3, to: 4 },
  { from: 4, to: 5 },
];

function dist(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

describe("forceLayout", () => {
  it("is deterministic and finite", () => {
    const a = forceLayout(nodes, edges);
    const b = forceLayout(nodes, edges);
    expect([...a.entries()]).toEqual([...b.entries()]);
    for (const p of a.values()) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });

  it("keeps nodes apart and linked nodes reasonably close", () => {
    const p = forceLayout(nodes, edges, { linkDistance: 100 });
    for (const i of nodes)
      for (const j of nodes) if (i < j) expect(dist(p.get(i) as never, p.get(j) as never)).toBeGreaterThan(30);
    for (const e of edges) expect(dist(p.get(e.from) as never, p.get(e.to) as never)).toBeLessThan(300);
  });

  it("respects fixed nodes and starts from initial positions", () => {
    const initial = new Map([[0, { x: 500, y: -200 }]]);
    const p = forceLayout(nodes, edges, { initial, fixed: new Set([0]) });
    expect(p.get(0)).toEqual({ x: 500, y: -200 });
  });

  it("handles empty and single-node graphs", () => {
    expect(forceLayout([], []).size).toBe(0);
    expect(forceLayout([7], []).get(7)).toBeDefined();
    expect(bounds([], 10)).toEqual({ x: -10, y: -10, width: 20, height: 20 });
    expect(
      bounds(
        [
          { x: 0, y: 0 },
          { x: 10, y: 5 },
        ],
        1,
      ),
    ).toEqual({ x: -1, y: -1, width: 12, height: 7 });
    // Grown around the centre to the minimum size, so small graphs aren't blown up.
    const two = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    expect(bounds(two, 5, 100, 50)).toEqual({ x: -45, y: -25, width: 100, height: 50 });
  });
});
