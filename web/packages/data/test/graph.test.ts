import { describe, expect, it } from "vitest";
import {
  displayName,
  ENDPOINT_TOLERANCE,
  effectiveTransitionTags,
  FramesNotLoadedError,
  followSteps,
  formatSteps,
  formatTagQuery,
  grow,
  isConnectedPath,
  maxJointDistanceSq,
  neighbourPositions,
  neighbours,
  type Pose,
  parseLegacySteps,
  parseSteps,
  parseSubstrings,
  parseTagQuery,
  resolveLegacySteps,
  type Step,
  searchPositions,
  searchText,
  searchTransitions,
  shortestPath,
  stepFrom,
  stepTo,
  tagRefinements,
  transitionHasTag,
} from "../src/index.ts";
import { db, P, T } from "./db.ts";

describe("string helpers", () => {
  it("parses and formats composer step lists (ids)", () => {
    expect(parseSteps("t_0123abcd,-t_zzzz9999")).toEqual([
      { transition: "t_0123abcd", reverse: false },
      { transition: "t_zzzz9999", reverse: true },
    ]);
    expect(formatSteps(parseSteps("t_0123abcd,-t_zzzz9999"))).toBe("t_0123abcd,-t_zzzz9999");
    expect(() => parseSteps("12")).toThrow();
    expect(() => parseSteps("t_0123abcl")).toThrow(); // "l" is not in the id alphabet
  });

  it("parses legacy index-based step lists", () => {
    expect(parseLegacySteps("217,-34")).toEqual([
      { index: 217, reverse: false },
      { index: 34, reverse: true },
    ]);
    expect(parseLegacySteps("t_0123abcd")).toBeNull();
    expect(parseLegacySteps("")).toBeNull();
  });

  it("parses and formats tag queries", () => {
    expect(parseTagQuery("side_control,-top_kneeling")).toEqual([
      { tag: "side_control", include: true },
      { tag: "top_kneeling", include: false },
    ]);
    expect(formatTagQuery(parseTagQuery("a,-b"))).toBe("a,-b");
    expect(parseSubstrings("  Kimura  Grip")).toEqual(["kimura", "grip"]);
  });
});

describe("graph helpers", () => {
  it("has the documented counts", () => {
    const d = db();
    expect(d.positions.length).toBe(725);
    expect(d.transitions.length).toBe(1485);
    expect(d.positions.filter((n) => n.name === null).length).toBe(124);
  });

  it("display names", () => {
    const n0 = P(0);
    expect(displayName(n0)).toBe("side ctrl w/ near open elbow and crossface");
    expect(displayName(n0, "\n")).toBe("side ctrl w/\nnear open elbow\nand crossface");
    const unnamed = db().positions.find((n) => n.name === null);
    if (!unnamed) throw new Error("no unnamed position");
    expect(displayName(unnamed)).toBe(unnamed.id);
  });

  it("legacy indices resolve to the same entities", () => {
    const d = db();
    expect(d.legacyPosition(259)).toBe(P(259));
    expect(d.legacyTransition(1225)).toBe(T(1225));
    expect(d.legacyPosition(725)).toBeUndefined();
    expect(resolveLegacySteps(d, [{ index: 12, reverse: true }])).toEqual([{ transition: T(12).id, reverse: true }]);
    expect(resolveLegacySteps(d, [{ index: 99999, reverse: false }])).toBeNull();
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
    const n0 = P(0);
    const ns = neighbours(d, n0.id);
    expect(ns.length).toBe(n0.outgoing.length + n0.incoming.length);
    expect(ns.filter((x) => x.direction === "out").map((x) => x.position)).toContain(P(259).id); // transition 0
    for (const x of ns) expect(neighbourPositions(d, n0.id)).toContain(x.position);
  });

  it("the self-loop (transition 1225) is a neighbour of its own position", () => {
    const t = T(1225);
    expect(t.from.position).toBe(t.to.position);
    expect(neighbourPositions(db(), t.from.position)).toContain(t.from.position);
  });

  it("shortestPath finds minimal connected paths", () => {
    const d = db();
    expect(shortestPath(d, P(0).id, P(0).id)).toEqual([]);
    expect(shortestPath(d, P(0).id, P(259).id)).toEqual([{ transition: T(0).id, reverse: false }]);
    let found = 0;
    for (let i = 0; i < 40; i++) {
      const a = P((i * 97) % d.positions.length).id;
      const b = P((i * 389 + 11) % d.positions.length).id;
      const p = shortestPath(d, a, b);
      if (p === null || p.length === 0) continue;
      found++;
      expect(isConnectedPath(d, p)).toBe(true);
      expect(stepFrom(d, p[0] as Step).position).toBe(a);
      expect(stepTo(d, p[p.length - 1] as Step).position).toBe(b);
      const rest = shortestPath(d, stepTo(d, p[0] as Step).position, b);
      expect(rest?.length).toBe(p.length - 1);
    }
    expect(found).toBeGreaterThan(10);
  });

  it("grow collects the connected region satisfying a predicate", () => {
    const d = db();
    const side = grow(d, P(0).id, (n) => d.position(n)?.tags.includes("side_control") ?? false);
    expect(side).toContain(P(0).id);
    for (const n of side) expect(d.position(n)?.tags).toContain("side_control");
  });

  it("followSteps joins transitions seamlessly (within the endpoint tolerance)", () => {
    const d = db();
    let seams = 0;
    for (let i = 0; i < 80 && seams < 40; i++) {
      const p = shortestPath(d, P((i * 53) % 725).id, P((i * 211 + 5) % 725).id);
      if (!p || p.length < 2) continue;
      const frames = followSteps(d, p, { center: false });
      const expected = p.reduce((acc, s) => acc + (d.transition(s.transition)?.frame_count ?? 0) - 1, 1);
      expect(frames.length).toBe(expected);
      for (let k = 1; k < p.length; k++) {
        const before = followSteps(d, p.slice(0, k), { center: false });
        const seam = before.length - 1;
        const gap = maxJointDistanceSq(before[seam] as Pose, frames[seam] as Pose);
        expect(gap).toBeLessThanOrEqual(4 * ENDPOINT_TOLERANCE);
        seams++;
      }
    }
    expect(seams).toBeGreaterThan(10);
  });

  it("followSteps needs loaded frames", async () => {
    const { createDb } = await import("../src/index.ts");
    const { exported } = await import("./db.ts");
    const lazy = createDb(exported().index, () => new Promise(() => {}));
    expect(() => followSteps(lazy, [{ transition: T(0).id, reverse: false }])).toThrow(FramesNotLoadedError);
  });
});

describe("tag queries (search page semantics)", () => {
  it("transition has tag if its own tags or both endpoints have it", () => {
    const d = db();
    let viaEndpoints = 0;
    for (const t of d.transitions) {
      const from = d.position(t.from.position);
      const to = d.position(t.to.position);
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
    expect(searchPositions(d, {}).length).toBe(725);
    expect(searchTransitions(d, {}).length).toBe(1485);
    const sc = searchPositions(d, { tags: [{ tag: "side_control", include: true }] });
    expect(sc.length).toBeGreaterThan(5);
    expect(sc).toContain(P(0).id);
    const scNotKneeling = searchPositions(d, { tags: parseTagQuery("side_control,-top_kneeling") });
    expect(scNotKneeling).not.toContain(P(0).id);
    expect(scNotKneeling.length).toBeLessThan(sc.length);
    const kimura = searchTransitions(d, { substrings: parseSubstrings("KIMURA") });
    expect(kimura.length).toBeGreaterThan(0);
    for (const id of kimura) {
      const t = d.transition(id);
      if (!t) throw new Error(id);
      expect(searchText(t).join(" ").toLowerCase()).toContain("kimura");
    }
    // Names are matched as display text (the old "\n" markers are gone): "w/ near" spans a line break.
    expect(searchPositions(d, { substrings: ["w/ near open"] })).toContain(P(0).id);
  });

  it("refinements only list tags that split the results", () => {
    const d = db();
    const q = { tags: parseTagQuery("side_control") };
    const refs = tagRefinements(d, q);
    expect(refs.length).toBeGreaterThan(0);
    const positions = searchPositions(d, q).length;
    const trans = searchTransitions(d, q).length;
    for (const r of refs) {
      expect(r.tag).not.toBe("side_control");
      expect(r.positionsIn + r.positionsOut).toBe(positions);
      expect(r.transitionsIn + r.transitionsOut).toBe(trans);
      expect((r.positionsIn > 0 && r.positionsOut > 0) || (r.transitionsIn > 0 && r.transitionsOut > 0)).toBe(true);
    }
  });
});
