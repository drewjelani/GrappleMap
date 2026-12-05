// Parity of the TypeScript graph builder and the v2 export with grapplemap-tojson (v1, C++).
// Needs grapplemap.json (GM_JSON, or <repo>/out/editor-bundle/tojson/grapplemap.json: the editor
// bundle, see doc/dev.md); skipped without it. CI always has it. Keep while the C++ is in the repo.

import { describe, expect, it } from "vitest";
import { ENDPOINT_TOLERANCE, maxJointDistanceSq, normalizeDescription, type Pose, reorient } from "../src/index.ts";
import { db, graph, haveJson, v1Json } from "./db.ts";

describe.skipIf(!haveJson)("parity with grapplemap-tojson", () => {
  it("db_md5, counts and order", () => {
    const j = v1Json();
    expect(db().db_md5).toBe(j.db_md5);
    expect(graph().positions.length).toBe(j.nodes.length);
    expect(graph().transitions.length).toBe(j.transitions.length);
  });

  it("positions: descriptions, line numbers, poses (exact) and steps, named and unnamed", () => {
    const j = v1Json();
    graph().positions.forEach((p, i) => {
      const n = j.nodes[i];
      if (!n) throw new Error(`v1 node ${i}`);
      expect(p.description).toEqual(n.description);
      expect(p.line_nr).toBe(n.line_nr);
      // toStrictEqual on numbers is exact (Object.is).
      expect(p.pose).toStrictEqual(n.pose);
      expect(p.incoming).toEqual(n.incoming);
      expect(p.outgoing).toEqual(n.outgoing);
    });
  });

  it("transitions: frames (exact), flags and endpoints (reorientation within 1e-12)", () => {
    const j = v1Json();
    graph().transitions.forEach((t, i) => {
      const u = j.transitions[i];
      if (!u) throw new Error(`v1 transition ${i}`);
      expect(t.description).toEqual(u.description);
      expect(t.line_nr).toBe(u.line_nr);
      expect(t.detailed).toBe(u.detailed);
      expect(t.bidirectional).toBe(u.bidirectional);
      expect(t.frames).toStrictEqual(u.frames);
      for (const k of ["from", "to"] as const) {
        const a = t[k];
        const b = u[k];
        expect(a.position).toBe(b.node);
        expect(a.reorientation.mirror).toBe(b.reorientation.mirror);
        expect(a.reorientation.swap_players).toBe(b.reorientation.swap_players);
        expect(Math.abs(a.reorientation.angle - b.reorientation.angle)).toBeLessThan(1e-12);
        for (let c = 0; c < 3; c++)
          expect(Math.abs((a.reorientation.offset[c] ?? 0) - (b.reorientation.offset[c] ?? 0))).toBeLessThan(1e-12);
      }
    });
  });

  it("v2 export: the same graph under stable ids (legacy_index = v1 id), normalized fields agree", () => {
    const j = v1Json();
    const d = db();
    d.positions.forEach((p, i) => {
      const n = j.nodes[i];
      if (!n) throw new Error(`v1 node ${i}`);
      expect(p.legacy_index).toBe(i);
      expect(p.pose).toStrictEqual(n.pose);
      expect(p.tags).toEqual(n.tags);
      expect(p.properties).toEqual(n.properties);
      expect(p.name).toBe(n.name === null ? null : normalizeDescription(n.description).name);
      expect(p.outgoing.map((s) => [d.transition(s.transition)?.legacy_index, s.reverse])).toEqual(
        n.outgoing.map((s) => [s.transition, s.reverse]),
      );
    });
    d.transitions.forEach((t, i) => {
      const u = j.transitions[i];
      if (!u) throw new Error(`v1 transition ${i}`);
      expect(t.legacy_index).toBe(i);
      expect(d.position(t.from.position)?.legacy_index).toBe(u.from.node);
      expect(d.position(t.to.position)?.legacy_index).toBe(u.to.node);
      expect(t.tags).toEqual(u.tags);
      expect(t.properties).toEqual(u.properties);
      expect(t.top).toBe(u.properties.includes("top"));
    });
  });
});

describe("v2 endpoints (rounded reorientations) still satisfy the reorientation equation", () => {
  it("frames[0] ≈ reorient(from.pose, from.reorientation), last ≈ reorient(to.pose, to.reorientation)", () => {
    const d = db();
    let worst = 0;
    for (const t of d.transitions) {
      const frames = d.loadedFrames(t.id) as Pose[];
      const a = maxJointDistanceSq(
        reorient(d.position(t.from.position)?.pose as Pose, t.from.reorientation),
        frames[0] as Pose,
      );
      const b = maxJointDistanceSq(
        reorient(d.position(t.to.position)?.pose as Pose, t.to.reorientation),
        frames[frames.length - 1] as Pose,
      );
      worst = Math.max(worst, a, b);
    }
    expect(worst).toBeLessThanOrEqual(ENDPOINT_TOLERANCE);
  });
});
