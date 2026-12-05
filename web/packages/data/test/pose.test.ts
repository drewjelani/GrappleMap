import { describe, expect, it } from "vitest";
import {
  canonicalReorientation,
  composeReorientations,
  ENDPOINT_TOLERANCE,
  IDENTITY_REORIENTATION,
  inverseReorientation,
  isReoriented,
  Joint,
  lerpPose,
  maxJointDistanceSq,
  mirrorPose,
  orientCanonically,
  type Pose,
  type Reorientation,
  reorient,
  reorientedDistanceSq,
  rotateY,
} from "../src/index.ts";
import { db } from "./db.ts";

const close = (a: Pose, b: Pose, tol = 1e-12) => maxJointDistanceSq(a, b) <= tol;

function samplePose(): Pose {
  const p: Pose = [[], []];
  for (let pl = 0; pl < 2; pl++)
    for (let j = 0; j < 23; j++)
      p[pl as 0 | 1].push([Math.sin(j + pl * 7) * 0.8, 0.05 + j * 0.03, Math.cos(j * 3 + pl) * 0.6]);
  return p;
}

const reos: Reorientation[] = [
  { mirror: false, swap_players: false, angle: 0.7, offset: [0.3, 0, -0.2] },
  { mirror: true, swap_players: false, angle: -2.1, offset: [-0.5, 0.1, 0.4] },
  { mirror: true, swap_players: true, angle: 3.0, offset: [0.05, 0, 0.9] },
  { mirror: false, swap_players: true, angle: -0.4, offset: [1, 0, 1] },
];

describe("reorientation algebra", () => {
  it("rotateY follows the documented formula", () => {
    const [x, y, z] = rotateY([1, 2, 3], 0.5);
    expect(x).toBeCloseTo(Math.cos(0.5) + 3 * Math.sin(0.5), 12);
    expect(y).toBe(2);
    expect(z).toBeCloseTo(-Math.sin(0.5) + 3 * Math.cos(0.5), 12);
  });

  it("identity is a no-op", () => {
    const p = samplePose();
    expect(close(reorient(p, IDENTITY_REORIENTATION), p)).toBe(true);
  });

  it("mirror swaps left/right joints and negates x", () => {
    const p = samplePose();
    const m = mirrorPose(p);
    expect(m[0][Joint.LeftHand]).toEqual([
      -(p[0][Joint.RightHand]?.[0] ?? 0),
      p[0][Joint.RightHand]?.[1],
      p[0][Joint.RightHand]?.[2],
    ]);
    expect(close(mirrorPose(m), p)).toBe(true);
  });

  for (const r of reos)
    it(`inverse undoes ${JSON.stringify(r)}`, () => {
      const p = samplePose();
      expect(close(reorient(reorient(p, r), inverseReorientation(r)), p)).toBe(true);
    });

  for (const a of reos)
    for (const b of reos)
      it(`compose(a, b) = a then b (${a.angle}, ${b.angle})`, () => {
        const p = samplePose();
        expect(close(reorient(p, composeReorientations(a, b)), reorient(reorient(p, a), b))).toBe(true);
      });

  it("lerpPose interpolates linearly", () => {
    const a = samplePose();
    const b = reorient(a, reos[0] as Reorientation);
    expect(close(lerpPose(a, b, 0), a)).toBe(true);
    expect(close(lerpPose(a, b, 1), b)).toBe(true);
    const mid = lerpPose(a, b, 0.5);
    expect(mid[1][5]?.[0]).toBeCloseTo(((a[1][5]?.[0] ?? 0) + (b[1][5]?.[0] ?? 0)) / 2, 12);
  });

  it("canonical orientation: blue core in +z of red core, centred", () => {
    const p = reorient(samplePose(), reos[1] as Reorientation);
    const c = orientCanonically(p, { mirror: false });
    const r0 = c[0][Joint.Core] ?? [0, 0, 0];
    const r1 = c[1][Joint.Core] ?? [0, 0, 0];
    expect(r1[0] - r0[0]).toBeCloseTo(0, 12);
    expect(r1[2] - r0[2]).toBeGreaterThan(0);
    expect(r0[0] + r1[0]).toBeCloseTo(0, 12);
    expect(r0[2] + r1[2]).toBeCloseTo(0, 12);
    const m = reorient(p, canonicalReorientation(p));
    expect(m[1][Joint.Head]?.[0]).toBeLessThanOrEqual(0);
  });
});

describe("endpoints of every transition", () => {
  it("frames[0] and frames[last] ≈ reorient(position pose, endpoint reorientation)", () => {
    const d = db();
    let worst = 0;
    for (const t of d.transitions) {
      const frames = d.loadedFrames(t.id) as Pose[];
      const first = frames[0] as Pose;
      const last = frames[frames.length - 1] as Pose;
      const a = maxJointDistanceSq(first, reorient(d.position(t.from.position)?.pose as Pose, t.from.reorientation));
      const b = maxJointDistanceSq(last, reorient(d.position(t.to.position)?.pose as Pose, t.to.reorientation));
      expect(a, `transition ${t.id} from`).toBeLessThanOrEqual(ENDPOINT_TOLERANCE);
      expect(b, `transition ${t.id} to`).toBeLessThanOrEqual(ENDPOINT_TOLERANCE);
      worst = Math.max(worst, a, b);
    }
    // doc/json-format.md: worst mismatch in the current database is 0.000278 m².
    expect(worst).toBeLessThan(0.0003);
  });
});

describe("isReoriented", () => {
  it("recognises reoriented copies (mirror, swap, rotation, offset) and rejects other positions", () => {
    const d = db();
    const p = d.positions[0]?.pose as Pose;
    const r = { mirror: true, swap_players: true, angle: 1.234, offset: [0.3, 0, -0.7] as [number, number, number] };
    const q = reorient(p, r);
    const found = isReoriented(p, q);
    expect(found).not.toBeNull();
    expect(maxJointDistanceSq(reorient(p, found as typeof r), q)).toBeLessThan(1e-20);
    expect(reorientedDistanceSq(p, q)).toBeLessThan(1e-20);
    expect(isReoriented(p, d.positions[1]?.pose as Pose)).toBeNull();
    expect(reorientedDistanceSq(p, d.positions[1]?.pose as Pose)).toBeGreaterThan(ENDPOINT_TOLERANCE);
  });
});
