import { describe, expect, it } from "vitest";
import {
  displayName,
  ENDPOINT_TOLERANCE,
  effectiveTransitionTags,
  followSteps,
  formatSteps,
  formatTagQuery,
  grow,
  isConnectedPath,
  maxJointDistanceSq,
  nameLines,
  neighbourNodes,
  neighbours,
  type Pose,
  parseSteps,
  parseSubstrings,
  parseTagQuery,
  type Step,
  searchNodes,
  searchTransitions,
  shortestPath,
  stepFrom,
  stepTo,
  tagRefinements,
  transitionHasTag,
} from "../src/index.ts";
import { db, haveJson } from "./db.ts";

describe("string helpers", () => {
  it("parses and formats composer step lists", () => {
    expect(parseSteps("217,-34")).toEqual([
      { transition: 217, reverse: false },
      { transition: 34, reverse: true },
    ]);
    expect(formatSteps(parseSteps("1,-2,3"))).toBe("1,-2,3");
    expect(() => parseSteps("x")).toThrow();
  });

  it("parses and formats tag queries", () => {
    expect(parseTagQuery("side_control,-top_kneeling")).toEqual([
      { tag: "side_control", include: true },
      { tag: "top_kneeling", include: false },
    ]);
    expect(formatTagQuery(parseTagQuery("a,-b"))).toBe("a,-b");
    expect(parseSubstrings("  Kimura  Grip")).toEqual(["kimura", "grip"]);
  });

  it("splits names on literal \\n markers", () => {
    expect(nameLines("side ctrl w/\\nnear open elbow")).toEqual(["side ctrl w/", "near open elbow"]);
  });
});

describe.skipIf(!haveJson)("graph helpers (grapplemap.json)", () => {
  it("has the documented counts", () => {
    const d = db();
    expect(d.nodes.length).toBe(725);
    expect(d.transitions.length).toBe(1485);
    expect(d.nodes.filter((n) => n.name === null).length).toBe(124);
  });

  it("display names", () => {
    const d = db();
    const n0 = d.nodes[0];
    if (!n0) throw new Error("no node 0");
    expect(displayName(n0)).toBe("side ctrl w/ near open elbow and crossface");
    expect(displayName(n0, "\n")).toBe("side ctrl w/\nnear open elbow\nand crossface");
    const unnamed = d.nodes.find((n) => n.name === null);
    if (!unnamed) throw new Error("no unnamed node");
    expect(displayName(unnamed)).toBe(`p${unnamed.id}`);
  });

  it("stepFrom/stepTo honour reverse", () => {
    const d = db();
    const t = d.transitions.find((x) => x.bidirectional);
    if (!t) throw new Error("no bidirectional transition");
    expect(stepFrom(d, { transition: t.id, reverse: true })).toBe(t.to);
    expect(stepTo(d, { transition: t.id, reverse: true })).toBe(t.from);
  });

  it("neighbours cover outgoing and incoming steps", () => {
    const d = db();
    const n0 = d.nodes[0];
    if (!n0) throw new Error("no node 0");
    const ns = neighbours(d, 0);
    expect(ns.length).toBe(n0.outgoing.length + n0.incoming.length);
    expect(ns.filter((x) => x.direction === "out").map((x) => x.node)).toContain(259); // transition 0
    for (const x of ns) expect(neighbourNodes(d, 0)).toContain(x.node);
  });

  it("the self-loop (transition 1225) is a neighbour of its own node", () => {
    const d = db();
    const t = d.transitions[1225];
    expect(t?.from.node).toBe(t?.to.node);
    expect(neighbourNodes(d, t?.from.node ?? -1)).toContain(t?.from.node);
  });

  it("shortestPath finds minimal connected paths", () => {
    const d = db();
    expect(shortestPath(d, 0, 0)).toEqual([]);
    expect(shortestPath(d, 0, 259)).toEqual([{ transition: 0, reverse: false }]);
    // A few random pairs: whatever is found must be connected, start and end right, and be
    // no longer than any path found from the neighbours (BFS optimality spot check).
    let found = 0;
    for (let i = 0; i < 40; i++) {
      const a = (i * 97) % d.nodes.length;
      const b = (i * 389 + 11) % d.nodes.length;
      const p = shortestPath(d, a, b);
      if (p === null || p.length === 0) continue;
      found++;
      expect(isConnectedPath(d, p)).toBe(true);
      expect(stepFrom(d, p[0] as Step).node).toBe(a);
      expect(stepTo(d, p[p.length - 1] as Step).node).toBe(b);
      const rest = shortestPath(d, stepTo(d, p[0] as Step).node, b);
      expect(rest?.length).toBe(p.length - 1);
    }
    expect(found).toBeGreaterThan(10);
  });

  it("grow collects the connected region satisfying a predicate", () => {
    const d = db();
    const side = grow(d, 0, (n) => d.nodes[n]?.tags.includes("side_control") ?? false);
    expect(side).toContain(0);
    for (const n of side) expect(d.nodes[n]?.tags).toContain("side_control");
  });

  it("followSteps joins transitions seamlessly (within the endpoint tolerance)", () => {
    const d = db();
    let seams = 0;
    for (let i = 0; i < 80 && seams < 40; i++) {
      const p = shortestPath(d, (i * 53) % d.nodes.length, (i * 211 + 5) % d.nodes.length);
      if (!p || p.length < 2) continue;
      const frames = followSteps(d, p, { center: false });
      const expected = p.reduce((acc, s) => acc + (d.transitions[s.transition]?.frames.length ?? 0) - 1, 1);
      expect(frames.length).toBe(expected);
      for (let k = 1; k < p.length; k++) {
        // The last frame of step k-1 (as placed by the shorter sequence) vs the first frame of
        // step k: both are within ENDPOINT_TOLERANCE of the same reoriented node pose.
        const before = followSteps(d, p.slice(0, k), { center: false });
        const seam = before.length - 1;
        const gap = maxJointDistanceSq(before[seam] as Pose, frames[seam] as Pose);
        expect(gap).toBeLessThanOrEqual(4 * ENDPOINT_TOLERANCE);
        seams++;
      }
    }
    expect(seams).toBeGreaterThan(10);
  });

  it("followSteps seam: the shared frame is the reoriented endpoint of both steps", () => {
    const d = db();
    const p = shortestPath(d, 0, 259);
    const n259 = d.nodes[259];
    if (!p || !n259) throw new Error("setup");
    const next = n259.outgoing.find((s) => !s.reverse);
    if (!next) throw new Error("no outgoing");
    const steps = [...p, next];
    const frames = followSteps(d, steps, { center: false });
    const t0 = d.transitions[0];
    const t1 = d.transitions[next.transition];
    if (!t0 || !t1) throw new Error("setup");
    const seamIndex = t0.frames.length - 1;
    // Frame after the seam must be close to the first motion of t1 placed at the seam.
    const d1 = maxJointDistanceSq(frames[seamIndex] as Pose, frames[seamIndex + 1] as Pose);
    const own = maxJointDistanceSq(t1.frames[0] as Pose, t1.frames[1] as Pose);
    expect(Math.abs(Math.sqrt(d1) - Math.sqrt(own))).toBeLessThan(0.05);
  });
});

describe.skipIf(!haveJson)("tag queries (search page semantics)", () => {
  it("transition has tag if its own tags or both endpoints have it", () => {
    const d = db();
    let viaEndpoints = 0;
    for (const t of d.transitions) {
      const from = d.nodes[t.from.node];
      const to = d.nodes[t.to.node];
      for (const tag of d.tags) {
        const expected =
          t.tags.includes(tag) || ((from?.tags.includes(tag) ?? false) && (to?.tags.includes(tag) ?? false));
        if (transitionHasTag(d, t, tag) !== expected) throw new Error(`${t.id} ${tag}`);
        if (expected && !t.tags.includes(tag)) viaEndpoints++;
      }
      expect(effectiveTransitionTags(d, t).every((tag) => transitionHasTag(d, t, tag))).toBe(true);
    }
    expect(viaEndpoints).toBeGreaterThan(1000);
  });

  it("search by include/exclude tags and substrings", () => {
    const d = db();
    expect(searchNodes(d, {}).length).toBe(725);
    expect(searchTransitions(d, {}).length).toBe(1485);
    const sc = searchNodes(d, { tags: [{ tag: "side_control", include: true }] });
    expect(sc.length).toBeGreaterThan(5);
    expect(sc).toContain(0);
    const scNotKneeling = searchNodes(
      d,
      parseTagQuery("side_control,-top_kneeling").length ? { tags: parseTagQuery("side_control,-top_kneeling") } : {},
    );
    expect(scNotKneeling).not.toContain(0);
    expect(scNotKneeling.length).toBeLessThan(sc.length);
    const kimura = searchTransitions(d, { substrings: parseSubstrings("KIMURA") });
    expect(kimura.length).toBeGreaterThan(0);
    for (const id of kimura) {
      const t = d.transitions[id];
      expect([...(t?.description ?? []), ...(t?.tags ?? [])].join(" ").toLowerCase()).toContain("kimura");
    }
  });

  it("refinements only list tags that split the results", () => {
    const d = db();
    const q = { tags: parseTagQuery("side_control") };
    const refs = tagRefinements(d, q);
    expect(refs.length).toBeGreaterThan(0);
    const nodes = searchNodes(d, q).length;
    const trans = searchTransitions(d, q).length;
    for (const r of refs) {
      expect(r.tag).not.toBe("side_control");
      expect(r.nodesIn + r.nodesOut).toBe(nodes);
      expect(r.transitionsIn + r.transitionsOut).toBe(trans);
      expect((r.nodesIn > 0 && r.nodesOut > 0) || (r.transitionsIn > 0 && r.transitionsOut > 0)).toBe(true);
    }
  });
});
