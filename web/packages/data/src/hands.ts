// Procedural capsule hands (doc/details-format.md "Rendering"): a palm frame from the wrist,
// hand and fingers joints, and four fingers plus a thumb (3 capsules each) posed by a hand-shape
// preset. Design inference, not from a source: the Feix grasp taxonomy seeds the one-hand shapes,
// the bimanual grips (gable, S-grip) are drawn as each hand's half of the grip. Pure geometry;
// renderers draw the capsules and hide the database's single "fingers" segment of that hand.

import type { HandShape } from "./detailVocab.ts";
import type { Capsule, LR } from "./posecodes.ts";
import { Joint as J, type PlayerPose, type Vec3 } from "./types.ts";

const sub = (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Readonly<Vec3>, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Readonly<Vec3>, b: Readonly<Vec3>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Readonly<Vec3>): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-9 ? scale(a, 1 / l) : [0, 0, 0];
};
const mix = (a: Readonly<Vec3>, ka: number, b: Readonly<Vec3>, kb: number): Vec3 => add(scale(a, ka), scale(b, kb));

/** An orthonormal frame on a hand. */
export interface PalmFrame {
  wrist: Vec3;
  /** The knuckles (the database's Hand joint). */
  knuckles: Vec3;
  /** Wrist → knuckles (unit). */
  along: Vec3;
  /** Out of the palm (unit): the way the fingers curl. */
  normal: Vec3;
  /** Toward the thumb (unit). */
  thumbward: Vec3;
  /** Wrist–knuckles distance (m). */
  length: number;
}

/**
 * The palm frame of one hand. The database's wrist → hand → fingers joints bend by ~60° on
 * average; the palm faces the way they bend. With `palmToward` (e.g. toward a gripped target, or
 * down for a post) the palm is turned to face that direction instead, about the wrist → hand axis.
 */
export function palmFrame(player: Readonly<PlayerPose>, side: LR, palmToward?: Readonly<Vec3>): PalmFrame {
  const L = side === "left";
  const wrist = player[L ? J.LeftWrist : J.RightWrist] as Vec3;
  const knuckles = player[L ? J.LeftHand : J.RightHand] as Vec3;
  const fingers = player[L ? J.LeftFingers : J.RightFingers] as Vec3;
  const elbow = player[L ? J.LeftElbow : J.RightElbow] as Vec3;
  const length = Math.hypot(...sub(knuckles, wrist)) || 0.08;
  let along = norm(sub(knuckles, wrist));
  if (along[0] === 0 && along[1] === 0 && along[2] === 0) along = norm(sub(wrist, elbow));
  if (along[0] === 0 && along[1] === 0 && along[2] === 0) along = [0, -1, 0];
  const perp = (v: Readonly<Vec3>) => norm(sub(v, scale(along, dot(v, along))));
  const isZero = (v: Readonly<Vec3>) => v[0] === 0 && v[1] === 0 && v[2] === 0;
  let normal = palmToward ? perp(palmToward) : ([0, 0, 0] as Vec3);
  if (isZero(normal)) normal = perp(sub(fingers, knuckles));
  if (isZero(normal)) normal = perp(sub(wrist, elbow));
  if (isZero(normal)) normal = perp([0, -1, 0]);
  if (isZero(normal)) normal = perp([1, 0, 0]);
  // Right hand: thumb on along × normal; left hand: the other way.
  const thumbward = scale(cross(along, normal), L ? -1 : 1);
  return { wrist, knuckles, along, normal, thumbward, length };
}

interface ShapeDef {
  /** Finger flexion at the three joints (degrees, toward the palm). */
  flex: readonly [number, number, number];
  /** Finger spread (degrees, index and pinky; middle and ring less). */
  spread: number;
  /** Thumb: abduction from the palm axis toward the thumb side, opposition toward the palm, flexion per joint. */
  thumb: { abd: number; opp: number; flex: readonly [number, number, number] };
}

/** The hand shapes, as joint angles. */
export const HAND_SHAPE_ANGLES: Readonly<Record<HandShape, Readonly<ShapeDef>>> = Object.freeze({
  open: { flex: [8, 10, 5], spread: 6, thumb: { abd: 45, opp: 15, flex: [5, 5, 5] } },
  c_grip: { flex: [35, 45, 25], spread: 1, thumb: { abd: 35, opp: 70, flex: [10, 20, 15] } },
  gable: { flex: [55, 70, 35], spread: 0, thumb: { abd: 10, opp: 15, flex: [5, 10, 10] } },
  s_grip: { flex: [75, 95, 55], spread: 0, thumb: { abd: 8, opp: 5, flex: [5, 5, 5] } },
  four_fingers_in: { flex: [5, 70, 55], spread: 0, thumb: { abd: 55, opp: -25, flex: [0, 0, 0] } },
  pistol: { flex: [80, 100, 60], spread: 0, thumb: { abd: 25, opp: 60, flex: [20, 40, 30] } },
  fist: { flex: [90, 105, 65], spread: 0, thumb: { abd: 20, opp: 70, flex: [30, 50, 30] } },
  post: { flex: [0, 0, 0], spread: 10, thumb: { abd: 50, opp: -5, flex: [0, 0, 0] } },
  cup: { flex: [25, 30, 20], spread: 0, thumb: { abd: 15, opp: 30, flex: [5, 10, 5] } },
});

/**
 * Finger capsule radius and the thumb's (m): a little thicker than real fingers, to read next to
 * the database's chunky capsule limbs.
 */
export const FINGER_RADIUS = 0.011;
export const THUMB_RADIUS = 0.013;

const DEG = Math.PI / 180;

/** Index, middle, ring, pinky: knuckle offset toward the thumb (m), length factor, spread factor. */
const FINGERS = [
  { offset: 0.03, back: 0, length: 0.95, spread: 1 },
  { offset: 0.01, back: 0.004, length: 1, spread: 0.3 },
  { offset: -0.01, back: 0, length: 0.95, spread: -0.3 },
  { offset: -0.029, back: -0.008, length: 0.78, spread: -1 },
] as const;
const PHALANGES = [0.042, 0.026, 0.02] as const;
const THUMB_BONES = [0.038, 0.03, 0.026] as const;

/**
 * Capsules for the fingers (index → pinky, 3 each, knuckle to tip) and the thumb (3, base to
 * tip) of one hand in a shape: 15 capsules, sized to the hand's wrist–knuckles length.
 */
export function handCapsules(
  player: Readonly<PlayerPose>,
  side: LR,
  shape: HandShape,
  palmToward?: Readonly<Vec3>,
): Capsule[] {
  const f = palmFrame(player, side, palmToward);
  const def = HAND_SHAPE_ANGLES[shape];
  const k = Math.min(Math.max(f.length / 0.08, 0.7), 1.3);
  const out: Capsule[] = [];
  for (const finger of FINGERS) {
    const sp = def.spread * finger.spread * DEG;
    const d0 = mix(f.along, Math.cos(sp), f.thumbward, Math.sin(sp));
    let p = add(add(f.knuckles, scale(f.thumbward, finger.offset * k)), scale(f.along, finger.back * k));
    let phi = 0;
    PHALANGES.forEach((bone, i) => {
      phi += (def.flex[i] ?? 0) * DEG;
      const dir = mix(d0, Math.cos(phi), f.normal, Math.sin(phi));
      const q = add(p, scale(dir, bone * finger.length * k));
      out.push({ a: p, b: q, r: FINGER_RADIUS });
      p = q;
    });
  }
  const t = def.thumb;
  let p = add(add(add(f.wrist, scale(f.along, 0.02 * k)), scale(f.thumbward, 0.022 * k)), scale(f.normal, 0.006 * k));
  const abd = t.abd * DEG;
  const opp = t.opp * DEG;
  const base = norm(
    mix(norm(mix(f.along, Math.cos(abd), f.thumbward, Math.sin(abd))), Math.cos(opp), f.normal, Math.sin(opp)),
  );
  // Thumb flexion curls it across the palm (toward the little finger, on the palm side).
  const across = norm(mix(f.thumbward, -1, f.normal, 1));
  let phi = 0;
  THUMB_BONES.forEach((bone, i) => {
    phi += (t.flex[i] ?? 0) * DEG;
    const dir = norm(mix(base, Math.cos(phi), across, Math.sin(phi)));
    const q = add(p, scale(dir, bone * k));
    out.push({ a: p, b: q, r: THUMB_RADIUS });
    p = q;
  });
  return out;
}

/** Number of capsules `handCapsules` returns. */
export const HAND_CAPSULE_COUNT = FINGERS.length * PHALANGES.length + THUMB_BONES.length;
