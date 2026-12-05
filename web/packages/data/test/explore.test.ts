import { describe, expect, it } from "vitest";
import { explorerSubgraph, isConnectedPath, neighbourNodes, randomPath, stepTo } from "../src/index.ts";
import { db, haveJson } from "./db.ts";

/** Deterministic PRNG (mulberry32) for repeatable random drills. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe.skipIf(!haveJson)("randomPath", () => {
  it("builds connected drills of at least minFrames keyframes without immediate repeats", () => {
    const d = db();
    for (let seed = 1; seed <= 50; seed++) {
      const steps = randomPath(d, 64, seeded(seed));
      expect(steps.length).toBeGreaterThan(0);
      expect(isConnectedPath(d, steps)).toBe(true);
      let frames = 0;
      for (const [i, s] of steps.entries()) {
        const t = d.transitions[s.transition];
        if (!t) throw new Error("bad transition");
        frames += t.detailed ? t.frames.length : t.frames.length * 2 - 1;
        if (i > 0) expect(steps[i - 1]?.transition).not.toBe(s.transition);
      }
      expect(frames).toBeGreaterThanOrEqual(64);
    }
  });

  it("is deterministic for a given random source", () => {
    expect(randomPath(db(), 64, seeded(7))).toEqual(randomPath(db(), 64, seeded(7)));
  });
});

describe.skipIf(!haveJson)("explorerSubgraph", () => {
  it("without expand: only the selection and the transitions among it", () => {
    const d = db();
    const t = d.transitions[0];
    if (!t) throw new Error("no transitions");
    const g = explorerSubgraph(d, [t.from.node, t.to.node], { expand: false });
    expect(g.nodes).toEqual([...new Set([t.from.node, t.to.node])]);
    expect(g.edges.map((e) => e.transition)).toContain(0);
    for (const e of g.edges) {
      expect(g.nodes).toContain(e.from);
      expect(g.nodes).toContain(e.to);
    }
  });

  it("with expand: adds every neighbour, selection first", () => {
    const d = db();
    const g = explorerSubgraph(d, [0]);
    expect(g.nodes[0]).toBe(0);
    expect(new Set(g.nodes)).toEqual(new Set([0, ...neighbourNodes(d, 0)]));
    // Every outgoing step of node 0 is an edge.
    const node = d.nodes[0];
    if (!node) throw new Error("no node 0");
    for (const s of node.outgoing) {
      expect(g.edges.some((e) => e.transition === s.transition)).toBe(true);
      expect(g.nodes).toContain(stepTo(d, s).node);
    }
  });

  it("rejects unknown nodes", () => {
    expect(() => explorerSubgraph(db(), [999_999])).toThrow(RangeError);
  });
});
