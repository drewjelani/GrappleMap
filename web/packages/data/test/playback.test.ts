import { describe, expect, it } from "vitest";
import {
  ALL_VIEWS,
  doubleFrames,
  ENDPOINT_TOLERANCE,
  framesHeadHeight,
  Joint,
  maxJointDistanceSq,
  mirrorViewX,
  mirrorViewY,
  PLAYBACK_TIMING,
  type Pose,
  parseViewCode,
  playbackDuration,
  playbackFrames,
  playbackPreview,
  rotateViewLeft,
  rotateViewRight,
  samplePlayback,
  smoothingFactor,
  targetTransitions,
  viewCamera,
  viewCode,
} from "../src/index.ts";
import { db, P, T } from "./db.ts";

function flatPose(v: number): Pose {
  return [Array.from({ length: 23 }, () => [v, v, v]), Array.from({ length: 23 }, () => [v, v, v])];
}

describe("playback timing", () => {
  const frames = [flatPose(0), flatPose(1), flatPose(2)];

  it("holds, interpolates, holds, loops", () => {
    const { holdStartMs: hs, msPerKeyframe: k } = PLAYBACK_TIMING;
    expect(playbackDuration(3)).toBe(500 + 2 * 100 + 600);
    expect(samplePlayback(frames, 0)[0][0]).toEqual([0, 0, 0]);
    expect(samplePlayback(frames, hs - 1)[0][0]).toEqual([0, 0, 0]);
    expect(samplePlayback(frames, hs + k / 2)[0][0]?.[0]).toBeCloseTo(0.5, 12);
    expect(samplePlayback(frames, hs + k * 1.25)[0][0]?.[0]).toBeCloseTo(1.25, 12);
    expect(samplePlayback(frames, hs + 2 * k + 10)[0][0]).toEqual([2, 2, 2]);
    expect(samplePlayback(frames, playbackDuration(3) + 1)[0][0]).toEqual([0, 0, 0]);
    expect(samplePlayback(frames, playbackDuration(3) + 1, { loop: false })[0][0]).toEqual([2, 2, 2]);
  });

  it("doubleFrames inserts midpoints", () => {
    const d = doubleFrames(frames);
    expect(d.length).toBe(5);
    expect(d[1]?.[1][3]).toEqual([0.5, 0.5, 0.5]);
  });

  it("smoothing matches 20% per 60 Hz frame", () => {
    expect(smoothingFactor(1000 / 60)).toBeCloseTo(0.2, 12);
    expect(smoothingFactor(0)).toBe(0);
    expect(1 - (1 - smoothingFactor(1000 / 120)) ** 2).toBeCloseTo(0.2, 12);
  });
});

describe("views", () => {
  it("codes round-trip", () => {
    for (const v of ALL_VIEWS) expect(parseViewCode(viewCode(v))).toEqual(v);
    expect(viewCode({ heading: 1, mirror: true })).toBe("E");
    expect(parseViewCode("x")).toBeNull();
  });

  it("rotations and mirrors are involutions/inverses", () => {
    for (const v of ALL_VIEWS) {
      expect(rotateViewLeft(rotateViewRight(v))).toEqual(v);
      expect(mirrorViewX(mirrorViewX(v))).toEqual(v);
      expect(mirrorViewY(mirrorViewY(v))).toEqual(v);
    }
  });

  it("camera: north looks from +z, east from -x, raised", () => {
    const n = viewCamera({ heading: 0, mirror: false }, 0.8);
    expect(n.position[0]).toBeCloseTo(0, 12);
    expect(n.position[2]).toBeGreaterThan(1);
    expect(n.position[1]).toBeGreaterThan(n.target[1]);
    const e = viewCamera({ heading: 1, mirror: false }, 0.8);
    expect(e.position[0]).toBeLessThan(-1);
    const dist = Math.hypot(n.position[0] - n.target[0], n.position[1] - n.target[1], n.position[2] - n.target[2]);
    expect(dist).toBeCloseTo(2.25, 12);
    expect(viewCamera({ heading: 0, mirror: false }, 1.8).target[1]).toBeGreaterThan(n.target[1]);
  });
});

describe("playbackFrames", () => {
  it("position: one canonical keyframe", () => {
    const f = playbackFrames(db(), { kind: "position", position: P(0).id });
    expect(f.length).toBe(1);
  });

  it("transition: densified unless detailed, starts canonical, colours match the start position", () => {
    const d = db();
    for (const t of d.transitions) {
      const f = playbackFrames(d, { kind: "transition", transition: t.id });
      expect(f.length).toBe(t.detailed ? t.frame_count : 2 * t.frame_count - 1);
      const start = f[0] as Pose;
      const c0 = start[0][Joint.Core] ?? [0, 0, 0];
      const c1 = start[1][Joint.Core] ?? [0, 0, 0];
      expect(Math.abs(c0[0] + c1[0])).toBeLessThan(1e-9);
      expect(Math.abs(c0[2] + c1[2])).toBeLessThan(1e-9);
      expect(c1[2] - c0[2]).toBeGreaterThanOrEqual(0);
    }
  });

  it("preview: the first frame within the endpoint tolerance (no frames needed)", () => {
    const d = db();
    let worst = 0;
    for (const t of d.transitions)
      for (const reverse of t.bidirectional ? [false, true] : [false]) {
        const target = { kind: "transition", transition: t.id, reverse } as const;
        const f = playbackFrames(d, target);
        const p = playbackPreview(d, target) as Pose;
        worst = Math.max(worst, maxJointDistanceSq(f[0] as Pose, p));
      }
    // Same tolerance as the endpoints, plus slack for the slightly different canonical orientation.
    expect(worst).toBeLessThan(4 * ENDPOINT_TOLERANCE);
    expect(playbackPreview(d, { kind: "steps", steps: [] })).toBeNull();
    expect(playbackPreview(d, { kind: "position", position: P(0).id })).toEqual(
      playbackFrames(d, { kind: "position", position: P(0).id })[0],
    );
  });

  it("steps: seamless and length adds up", () => {
    const d = db();
    const t0 = T(0);
    const next = d.position(t0.to.position)?.outgoing[0];
    if (!next) throw new Error("setup");
    const first = { transition: t0.id, reverse: false };
    const f = playbackFrames(d, { kind: "steps", steps: [first, next] });
    const a = playbackFrames(d, { kind: "transition", transition: t0.id }).length;
    const b = playbackFrames(d, { kind: "transition", transition: next.transition, reverse: next.reverse }).length;
    expect(f.length).toBe(a + b - 1);
    for (let i = 1; i < f.length; i++) expect(maxJointDistanceSq(f[i - 1] as Pose, f[i] as Pose)).toBeLessThan(0.3);
    expect(framesHeadHeight(f)).toBeGreaterThanOrEqual(0.8);
    expect(targetTransitions({ kind: "steps", steps: [first, next, first] })).toEqual(
      [t0.id, next.transition].filter((x, i, a) => a.indexOf(x) === i),
    );
  });
});
