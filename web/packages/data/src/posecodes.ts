// Posecodes: deterministic geometric facts computed from the 23 joints (PoseScript-style, see
// doc/details-format.md "Pose checks"). Body regions of the detail vocabulary are approximated by
// capsules between joints; the checks measure gaps between regions, which side of a player's
// midline a point is on, whether a point is medial or lateral to a left/right pair (a foot
// inside the hips), and heights. Pure functions on poses in any orientation (they only use
// distances, the player's own left/right axis and y = up), so they hold for mirrored and
// reoriented poses alike, as long as sides are mirrored along with the pose.

import type { BodyRegion, GiTarget, Side } from "./detailVocab.ts";
import { Joint as J, type PlayerPose, type Pose, type Vec3 } from "./types.ts";

export type LR = "left" | "right";

/** A point on a player: a joint, or a mix of two joints (`t` = 0 at `a`, 1 at `b`). */
type PointSpec = number | readonly [a: number, b: number, t: number];

/** A capsule between two points (a sphere if they coincide), radius in metres. */
interface RegionCapsule {
  a: PointSpec;
  b: PointSpec;
  r: number;
}

/** Joint indices by side: [left, right]. */
const PAIR = {
  toe: [J.LeftToe, J.RightToe],
  heel: [J.LeftHeel, J.RightHeel],
  ankle: [J.LeftAnkle, J.RightAnkle],
  knee: [J.LeftKnee, J.RightKnee],
  hip: [J.LeftHip, J.RightHip],
  shoulder: [J.LeftShoulder, J.RightShoulder],
  elbow: [J.LeftElbow, J.RightElbow],
  wrist: [J.LeftWrist, J.RightWrist],
  hand: [J.LeftHand, J.RightHand],
  fingers: [J.LeftFingers, J.RightFingers],
} as const;

const s = (k: keyof typeof PAIR, side: LR) => PAIR[k][side === "left" ? 0 : 1];
const cap = (a: PointSpec, b: PointSpec, r: number): RegionCapsule => ({ a, b, r });

/** The capsules approximating a region on one side (midline regions ignore `side`). */
function regionCapsules(region: BodyRegion, side: LR): RegionCapsule[] {
  switch (region) {
    case "hand":
      return [cap(s("wrist", side), s("fingers", side), 0.03)];
    case "wrist":
      return [cap(s("wrist", side), s("wrist", side), 0.03)];
    case "forearm":
      return [cap(s("elbow", side), s("wrist", side), 0.04)];
    case "elbow":
      return [cap(s("elbow", side), s("elbow", side), 0.05)];
    case "upper_arm":
      return [cap(s("shoulder", side), s("elbow", side), 0.06)];
    case "arm":
      return [cap(s("shoulder", side), s("elbow", side), 0.06), cap(s("elbow", side), s("wrist", side), 0.04)];
    case "shoulder":
      return [cap(s("shoulder", side), s("shoulder", side), 0.08)];
    case "armpit":
      return [cap([s("shoulder", side), J.Core, 0.3], [s("shoulder", side), J.Core, 0.3], 0.07)];
    case "hip":
      return [cap(s("hip", side), s("hip", side), 0.1)];
    case "thigh":
      return [cap(s("hip", side), s("knee", side), 0.085)];
    case "knee":
      return [cap(s("knee", side), s("knee", side), 0.06)];
    case "shin":
      return [cap(s("knee", side), s("ankle", side), 0.055)];
    case "leg":
      return [cap(s("hip", side), s("knee", side), 0.085), cap(s("knee", side), s("ankle", side), 0.055)];
    case "ankle":
      return [cap(s("ankle", side), s("ankle", side), 0.04)];
    case "heel":
      return [cap(s("heel", side), s("heel", side), 0.035)];
    case "foot":
      return [cap(s("heel", side), s("toe", side), 0.03), cap(s("ankle", side), s("toe", side), 0.03)];
    case "head":
    case "face":
    case "ear":
      return [cap(J.Head, J.Head, 0.11)];
    case "chin":
      return [cap([J.Neck, J.Head, 0.4], [J.Neck, J.Head, 0.4], 0.06)];
    case "neck":
      return [cap(J.Neck, [J.Neck, J.Head, 0.5], 0.06)];
    case "chest":
    case "back":
      return [cap(J.Neck, [J.Neck, J.Core, 0.6], 0.13)];
    case "stomach":
      return [cap([J.Neck, J.Core, 0.6], J.Core, 0.12)];
    case "waist":
      return [cap(J.Core, [J.LeftHip, J.RightHip, 0.5], 0.12)];
  }
}

/** Where a gi target is, approximately, on the body (for contact checks and markers). */
function giCapsules(garment: GiTarget, side: LR): RegionCapsule[] {
  switch (garment) {
    case "collar":
      return [cap(J.Neck, [J.Neck, s("shoulder", side), 0.6], 0.05)];
    case "lapel":
      return [cap([J.Neck, s("shoulder", side), 0.5], [s("shoulder", side), J.Core, 0.7], 0.06)];
    case "sleeve":
      return [cap([s("elbow", side), s("wrist", side), 0.3], s("wrist", side), 0.05)];
    case "pant":
      return [cap(s("knee", side), s("ankle", side), 0.06)];
    case "belt":
      return [cap([J.LeftHip, J.Core, 0.5], [J.RightHip, J.Core, 0.5], 0.1)];
  }
}

function point(p: Readonly<PlayerPose>, spec: PointSpec): Vec3 {
  if (typeof spec === "number") return p[spec] as Vec3;
  const a = p[spec[0]] as Vec3;
  const b = p[spec[1]] as Vec3;
  const t = spec[2];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** A resolved capsule in world coordinates. */
export interface Capsule {
  a: Vec3;
  b: Vec3;
  r: number;
}

function sides(side: Side | undefined): LR[] {
  return side === "left" || side === "right" ? [side] : ["left", "right"];
}

/** A region of one player, as capsules (both sides for "both", "unknown" or no side). */
export function regionGeometry(player: Readonly<PlayerPose>, region: BodyRegion, side?: Side): Capsule[] {
  const lrs = sides(side);
  const out: Capsule[] = [];
  const seen = new Set<string>();
  for (const lr of lrs)
    for (const c of regionCapsules(region, lr)) {
      const key = JSON.stringify(c);
      if (seen.has(key)) continue; // midline regions are the same on both sides
      seen.add(key);
      out.push({ a: point(player, c.a), b: point(player, c.b), r: c.r });
    }
  return out;
}

/** A gi target of one player, as capsules. */
export function giGeometry(player: Readonly<PlayerPose>, garment: GiTarget, side?: Side): Capsule[] {
  return sides(side).flatMap((lr) =>
    giCapsules(garment, lr).map((c) => ({ a: point(player, c.a), b: point(player, c.b), r: c.r })),
  );
}

// ── vector helpers ──────────────────────────────────────────────────────────────────────────

const sub = (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Readonly<Vec3>, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Readonly<Vec3>, b: Readonly<Vec3>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Readonly<Vec3>) => Math.hypot(a[0], a[1], a[2]);

/** The closest points between segments p1–q1 and p2–q2 (Ericson, Real-Time Collision Detection 5.1.9). */
function closestSegmentPoints(
  p1: Readonly<Vec3>,
  q1: Readonly<Vec3>,
  p2: Readonly<Vec3>,
  q2: Readonly<Vec3>,
): [Vec3, Vec3] {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  const eps = 1e-12;
  let sP: number;
  let tP: number;
  if (a <= eps && e <= eps) return [[...p1] as Vec3, [...p2] as Vec3];
  if (a <= eps) {
    sP = 0;
    tP = Math.min(Math.max(f / e, 0), 1);
  } else {
    const c = dot(d1, r);
    if (e <= eps) {
      tP = 0;
      sP = Math.min(Math.max(-c / a, 0), 1);
    } else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      sP = denom > eps ? Math.min(Math.max((b * f - c * e) / denom, 0), 1) : 0;
      tP = (b * sP + f) / e;
      if (tP < 0) {
        tP = 0;
        sP = Math.min(Math.max(-c / a, 0), 1);
      } else if (tP > 1) {
        tP = 1;
        sP = Math.min(Math.max((b - c) / a, 0), 1);
      }
    }
  }
  return [add(p1, scale(d1, sP)), add(p2, scale(d2, tP))];
}

export interface Contact {
  /** Surface-to-surface gap in metres (negative when the capsules overlap). */
  gap: number;
  /** The contact point: midway between the two surfaces at their closest. */
  point: Vec3;
}

/** The closest approach of two sets of capsules. */
export function contactBetween(a: readonly Capsule[], b: readonly Capsule[]): Contact {
  let best: Contact = { gap: Number.POSITIVE_INFINITY, point: [0, 0, 0] };
  for (const ca of a)
    for (const cb of b) {
      const [pa, pb] = closestSegmentPoints(ca.a, ca.b, cb.a, cb.b);
      const d = len(sub(pb, pa));
      const gap = d - ca.r - cb.r;
      if (gap < best.gap) {
        // The point between the surfaces along the line of centres.
        const dir = d > 1e-9 ? scale(sub(pb, pa), 1 / d) : ([0, 0, 0] as Vec3);
        const sa = add(pa, scale(dir, ca.r));
        const sb = sub(pb, scale(dir, cb.r));
        best = { gap, point: scale(add(sa, sb), 0.5) };
      }
    }
  return best;
}

/** Closest approach of a set of capsules to the mat (y = 0). */
export function contactWithMat(a: readonly Capsule[]): Contact {
  let best: Contact = { gap: Number.POSITIVE_INFINITY, point: [0, 0, 0] };
  for (const c of a)
    for (const p of [c.a, c.b]) {
      const gap = p[1] - c.r;
      if (gap < best.gap) best = { gap, point: [p[0], 0, p[2]] };
    }
  return best;
}

// ── frames of reference ─────────────────────────────────────────────────────────────────────

/** A player's left→right axis (unit, horizontal part of shoulders + hips), and their midline point. */
export function bodyAxes(player: Readonly<PlayerPose>): { right: Vec3; center: Vec3; up: Vec3; forward: Vec3 } {
  const ls = player[J.LeftShoulder] as Vec3;
  const rs = player[J.RightShoulder] as Vec3;
  const lh = player[J.LeftHip] as Vec3;
  const rh = player[J.RightHip] as Vec3;
  let right = add(sub(rs, ls), sub(rh, lh));
  right = scale(right, 1 / (len(right) || 1));
  const neck = player[J.Neck] as Vec3;
  const core = player[J.Core] as Vec3;
  let up = sub(neck, core);
  up = sub(up, scale(right, dot(up, right)));
  up = scale(up, 1 / (len(up) || 1));
  // Anatomical forward: up × right (the database's joint names are anatomical in its
  // right-handed, y-up frame; checked against the feet of standing positions).
  const forward: Vec3 = [
    up[1] * right[2] - up[2] * right[1],
    up[2] * right[0] - up[0] * right[2],
    up[0] * right[1] - up[1] * right[0],
  ];
  return { right, center: scale(add(neck, core), 0.5), up, forward };
}

/**
 * Which side of a player's midline (their own left/right) a point is on, and how far (m,
 * positive = their right). Within `deadband` of the midline counts as "center".
 */
export function lateralSide(
  player: Readonly<PlayerPose>,
  p: Readonly<Vec3>,
  deadband = 0.04,
): { side: LR | "center"; offset: number } {
  const { right, center } = bodyAxes(player);
  const offset = dot(sub(p, center), right);
  return { side: offset > deadband ? "right" : offset < -deadband ? "left" : "center", offset };
}

/**
 * Where a point is across a player's left/right pair of a region (hips, knees, …): `t` = 0 at
 * the left one, 1 at the right one (projected on the line between them). "inside" = between
 * them (medial), else outside on that side (lateral). `margin` (fraction) widens "inside".
 */
export function mediolateral(
  player: Readonly<PlayerPose>,
  region: BodyRegion,
  p: Readonly<Vec3>,
  margin = 0,
): { t: number; position: "inside" | "outside-left" | "outside-right" } {
  const centre = (lr: LR) => {
    const cs = regionGeometry(player, region, lr);
    const c = cs[0] as Capsule;
    return scale(add(c.a, c.b), 0.5);
  };
  const l = centre("left");
  const r = centre("right");
  const axis = sub(r, l);
  const n2 = dot(axis, axis) || 1;
  const t = dot(sub(p, l), axis) / n2;
  const position = t < -margin ? "outside-left" : t > 1 + margin ? "outside-right" : "inside";
  return { t, position };
}

/** Height of a player's head above the mat, and relative to another player's shoulder line. */
export function headHeight(
  player: Readonly<PlayerPose>,
  other?: Readonly<PlayerPose>,
): { aboveMat: number; belowShoulders: number | null } {
  const h = (player[J.Head] as Vec3)[1];
  if (!other) return { aboveMat: h, belowShoulders: null };
  const sh = ((other[J.LeftShoulder] as Vec3)[1] + (other[J.RightShoulder] as Vec3)[1]) / 2;
  return { aboveMat: h, belowShoulders: sh - h };
}

/** Which way a player's face points (unit vector): forward from the shoulders, tilted with the neck. */
export function faceDirection(player: Readonly<PlayerPose>): Vec3 {
  const ls = player[J.LeftShoulder] as Vec3;
  const rs = player[J.RightShoulder] as Vec3;
  const right = sub(rs, ls);
  const up = sub(player[J.Head] as Vec3, player[J.Neck] as Vec3);
  const f: Vec3 = [
    up[1] * right[2] - up[2] * right[1],
    up[2] * right[0] - up[0] * right[2],
    up[0] * right[1] - up[1] * right[0],
  ];
  const l = len(f);
  return l > 1e-9 ? scale(f, 1 / l) : [0, 0, 1];
}

/** Posecode thresholds (metres). Coarse on purpose: the 23-joint capsules are approximate. */
export const POSECODE_THRESHOLDS = Object.freeze({
  /** Surface gap at most this = touching (grips, hooks, frames, …). */
  contact: 0.1,
  /** Looser gap for arm wraps, under/overhooks, head placement (whole limbs, through gaps). */
  near: 0.16,
  /** A part this close to y = 0 is on the mat (posts). */
  mat: 0.08,
  /** A head this high or lower counts as "on the mat side" / low. */
  headLow: 0.32,
  /** Ear to ear: head capsules this close. */
  earToEar: 0.06,
  /** `mediolateral` margin for inside/outside (fraction of the pair's width). */
  medialMargin: 0.05,
});

export { sides as expandSides };

/** Mix of two points. */
export function lerpVec(a: Readonly<Vec3>, b: Readonly<Vec3>, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Both players of a pose by index. */
export function playerOf(pose: Readonly<Pose>, i: 0 | 1): Readonly<PlayerPose> {
  return pose[i];
}
