import { describe, expect, it } from "vitest";
import { explorerSubgraph, isConnectedPath, neighbourPositions, randomPath, stepTo } from "../src/index.ts";
import { db, P, T } from "./db.ts";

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

describe("randomPath", () => {
  it("builds connected drills of at least minFrames keyframes without immediate repeats", () => {
    const d = db();
    for (let seed = 1; seed <= 50; seed++) {
      const steps = randomPath(d, 64, seeded(seed));
      expect(steps.length).toBeGreaterThan(0);
      expect(isConnectedPath(d, steps)).toBe(true);
      let frames = 0;
      for (const [i, s] of steps.entries()) {
        const t = d.transition(s.transition);
        if (!t) throw new Error("bad transition");
        frames += t.detailed ? t.frame_count : t.frame_count * 2 - 1;
        if (i > 0) expect(steps[i - 1]?.transition).not.toBe(s.transition);
      }
      expect(frames).toBeGreaterThanOrEqual(64);
    }
  });

  it("is deterministic for a given random source", () => {
    expect(randomPath(db(), 64, seeded(7))).toEqual(randomPath(db(), 64, seeded(7)));
  });
});

describe("explorerSubgraph", () => {
  it("without expand: only the selection and the transitions among it", () => {
    const d = db();
    const t = T(0);
    const g = explorerSubgraph(d, [t.from.position, t.to.position], { expand: false });
    expect(g.nodes).toEqual([...new Set([t.from.position, t.to.position])]);
    expect(g.edges.map((e) => e.transition)).toContain(t.id);
    for (const e of g.edges) {
      expect(g.nodes).toContain(e.from);
      expect(g.nodes).toContain(e.to);
    }
  });

  it("with expand: adds every neighbour, selection first", () => {
    const d = db();
    const p0 = P(0);
    const g = explorerSubgraph(d, [p0.id]);
    expect(g.nodes[0]).toBe(p0.id);
    expect(new Set(g.nodes)).toEqual(new Set([p0.id, ...neighbourPositions(d, p0.id)]));
    // Every outgoing step of position 0 is an edge.
    for (const s of p0.outgoing) {
      expect(g.edges.some((e) => e.transition === s.transition)).toBe(true);
      expect(g.nodes).toContain(stepTo(d, s).position);
    }
  });

  it("rejects unknown positions", () => {
    expect(() => explorerSubgraph(db(), ["p_00000000"])).toThrow(RangeError);
  });
});
