// Pose math: reorientation (apply, compose, invert), mirroring, interpolation, matching.
// Ports of src/positions.{hpp,cpp} and src/gm.js. All functions are pure and return new arrays.

import { JOINT_COUNT, Joint, type PlayerPose, type Pose, type Reorientation, type Vec3 } from "./types.ts";

/** The database's `basicallySame` tolerance: max squared distance per joint, in m². */
export const ENDPOINT_TOLERANCE = 0.0016;

export const IDENTITY_REORIENTATION: Readonly<Reorientation> = Object.freeze({
  mirror: false,
  swap_players: false,
  angle: 0,
  offset: [0, 0, 0] as Vec3,
});

/** Rotate about +y: x' = cos·x + sin·z, z' = −sin·x + cos·z (GrappleMap's `yrot`). */
export function rotateY(v: Readonly<Vec3>, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
}

/** Swap each player's 10 left/right joint pairs (indices 2k and 2k+1). */
export function swapLimbs(player: Readonly<PlayerPose>): PlayerPose {
  const r = player.slice();
  for (let k = 0; k < 10; k++) {
    const a = r[2 * k] as Vec3;
    r[2 * k] = r[2 * k + 1] as Vec3;
    r[2 * k + 1] = a;
  }
  return r;
}

/** Mirror left/right: negate x and swap left/right joints of both players. */
export function mirrorPose(pose: Readonly<Pose>): Pose {
  return [
    swapLimbs(pose[0].map(([x, y, z]): Vec3 => [-x, y, z])),
    swapLimbs(pose[1].map(([x, y, z]): Vec3 => [-x, y, z])),
  ];
}

export function swapPlayers(pose: Readonly<Pose>): Pose {
  return [pose[1], pose[0]];
}

/**
 * Apply a reorientation: rotate about +y and translate, then mirror, then swap players
 * (`PositionReorientation::operator()`).
 */
export function reorient(pose: Readonly<Pose>, r: Readonly<Reorientation>): Pose {
  const [ox, oy, oz] = r.offset;
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  const move = (p: Readonly<PlayerPose>): PlayerPose =>
    p.map(([x, y, z]): Vec3 => [c * x + s * z + ox, y + oy, -s * x + c * z + oz]);
  let q: Pose = [move(pose[0]), move(pose[1])];
  if (r.mirror) q = mirrorPose(q);
  if (r.swap_players) q = swapPlayers(q);
  return q;
}

/** The reorientation that undoes `r`: `reorient(reorient(p, r), inverse(r)) ≈ p`. */
export function inverseReorientation(r: Readonly<Reorientation>): Reorientation {
  const neg: Vec3 = [-r.offset[0], -r.offset[1], -r.offset[2]];
  const offset = rotateY(neg, -r.angle);
  let angle = -r.angle;
  if (r.mirror) {
    angle = -angle;
    offset[0] = -offset[0];
  }
  return { mirror: r.mirror, swap_players: r.swap_players, angle, offset };
}

/** `a` then `b`: `reorient(p, compose(a, b)) ≈ reorient(reorient(p, a), b)`. */
export function composeReorientations(a: Readonly<Reorientation>, b: Readonly<Reorientation>): Reorientation {
  const mirror = a.mirror !== b.mirror;
  const swap_players = a.swap_players !== b.swap_players;
  if (a.mirror) {
    const boff: Vec3 = [-b.offset[0], b.offset[1], b.offset[2]];
    const ra = rotateY(a.offset, -b.angle);
    return {
      mirror,
      swap_players,
      angle: a.angle - b.angle,
      offset: [boff[0] + ra[0], boff[1] + ra[1], boff[2] + ra[2]],
    };
  }
  const ra = rotateY(a.offset, b.angle);
  return {
    mirror,
    swap_players,
    angle: a.angle + b.angle,
    offset: [b.offset[0] + ra[0], b.offset[1] + ra[1], b.offset[2] + ra[2]],
  };
}

export function distanceSq(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

/** Largest squared joint distance between two poses (same player order), in m². */
export function maxJointDistanceSq(a: Readonly<Pose>, b: Readonly<Pose>): number {
  let m = 0;
  for (const p of [0, 1] as const)
    for (let j = 0; j < JOINT_COUNT; j++) {
      const d = distanceSq(a[p][j] as Vec3, b[p][j] as Vec3);
      if (d > m) m = d;
    }
  return m;
}

/** True when every joint is within `tolerance` (squared distance, m²): the database's match rule. */
export function posesMatch(a: Readonly<Pose>, b: Readonly<Pose>, tolerance = ENDPOINT_TOLERANCE): boolean {
  return maxJointDistanceSq(a, b) <= tolerance;
}

/** Linear interpolation between two poses, `t` in [0, 1] (gm.js `interpolate_position`). */
export function lerpPose(a: Readonly<Pose>, b: Readonly<Pose>, t: number): Pose {
  const u = 1 - t;
  const lerpPlayer = (pa: Readonly<PlayerPose>, pb: Readonly<PlayerPose>): PlayerPose =>
    pa.map((ja, j): Vec3 => {
      const jb = pb[j] as Vec3;
      return [ja[0] * u + jb[0] * t, ja[1] * u + jb[1] * t, ja[2] * u + jb[2] * t];
    });
  return [lerpPlayer(a[0], b[0]), lerpPlayer(a[1], b[1])];
}

/** Midpoint of the two players' Core joints, with y = 0 (the mat point under the action). */
export function poseCenter(pose: Readonly<Pose>): Vec3 {
  const a = pose[0][Joint.Core] as Vec3;
  const b = pose[1][Joint.Core] as Vec3;
  return [(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2];
}

/** Translate poses so the average of both players' Core joints (over all poses) is at x = z = 0. */
export function centerPoses(poses: readonly Readonly<Pose>[]): Pose[] {
  if (poses.length === 0) return [];
  let x = 0;
  let z = 0;
  for (const p of poses) {
    const c = poseCenter(p);
    x += c[0];
    z += c[2];
  }
  const r: Reorientation = { ...IDENTITY_REORIENTATION, offset: [-x / poses.length, 0, -z / poses.length] };
  return poses.map((p) => reorient(p, r));
}

/** Highest head, at least 0.8 m (used to frame the camera, as in src/images.cpp). */
export function poseHeadHeight(pose: Readonly<Pose>): number {
  const h0 = (pose[0][Joint.Head] as Vec3)[1];
  const h1 = (pose[1][Joint.Head] as Vec3)[1];
  return Math.max(0.8, h0, h1);
}

/**
 * The reorientation that puts a pose in the canonical orientation used for position pages and
 * thumbnails (`canonical_reorientation_with_mirror` in src/positions.cpp): rotated so that the
 * blue player's Core is in the +z direction from the red player's Core, centred at x = z = 0,
 * and (with `mirror`, the default) mirrored so that the blue player's head has x < 0.
 */
export function canonicalReorientation(pose: Readonly<Pose>, options: { mirror?: boolean } = {}): Reorientation {
  const c0 = pose[0][Joint.Core] as Vec3;
  const c1 = pose[1][Joint.Core] as Vec3;
  const angle = -Math.atan2(c1[0] - c0[0], c1[2] - c0[2]);
  const r0 = rotateY(c0, angle);
  const r1 = rotateY(c1, angle);
  const offset: Vec3 = [-(r0[0] + r1[0]) / 2, 0, -(r0[2] + r1[2]) / 2];
  const r: Reorientation = { mirror: false, swap_players: false, angle, offset };
  if (options.mirror ?? true) {
    const head = rotateY(pose[1][Joint.Head] as Vec3, angle);
    r.mirror = head[0] + offset[0] >= 0;
  }
  return r;
}

export function orientCanonically(pose: Readonly<Pose>, options: { mirror?: boolean } = {}): Pose {
  return reorient(pose, canonicalReorientation(pose, options));
}

function headAlignment(a: Readonly<Pose>, b: Readonly<Pose>): Reorientation {
  const a0 = a[0][Joint.Head] as Vec3;
  const a1 = a[1][Joint.Head] as Vec3;
  const b0 = b[0][Joint.Head] as Vec3;
  const b1 = b[1][Joint.Head] as Vec3;
  const angle = Math.atan2(b1[0] - b0[0], b1[2] - b0[2]) - Math.atan2(a1[0] - a0[0], a1[2] - a0[2]);
  const r = rotateY(a0, angle);
  return { mirror: false, swap_players: false, angle, offset: [b0[0] - r[0], b0[1] - r[1], b0[2] - r[2]] };
}

/**
 * The four reorientations `isReoriented` tries, in its order: plain, mirrored, players swapped,
 * swapped and mirrored. Each is the rotation/offset that lines up the heads of `a` with `b`.
 */
function candidateReorientations(a: Readonly<Pose>, b: Readonly<Pose>): Reorientation[] {
  const r: Reorientation[] = [];
  for (const swap of [false, true]) {
    const bs = swap ? swapPlayers(b) : (b as Pose);
    r.push({ ...headAlignment(a, bs), swap_players: swap });
    r.push({ ...headAlignment(a, mirrorPose(bs)), mirror: true, swap_players: swap });
  }
  return r;
}

/**
 * If `b` is `a` reoriented (rotated about +y, moved, mirrored and/or with the players swapped), the
 * reorientation `r` with `reorient(a, r) ≈ b` (every joint within `tolerance`); otherwise null.
 * Port of `is_reoriented` in src/positions.cpp, which the loader uses to match transition
 * endpoints to positions: the heads are lined up, then the whole pose is compared.
 */
export function isReoriented(
  a: Readonly<Pose>,
  b: Readonly<Pose>,
  tolerance = ENDPOINT_TOLERANCE,
): Reorientation | null {
  const h2h = (p: Readonly<Pose>) => distanceSq(p[0][Joint.Head] as Vec3, p[1][Joint.Head] as Vec3);
  // The head-to-head distance doesn't change under reorientation.
  if (Math.abs(h2h(a) - h2h(b)) > 0.05) return null;
  for (const r of candidateReorientations(a, b)) if (posesMatch(reorient(a, r), b, tolerance)) return r;
  return null;
}

/**
 * Reorientation-invariant distance: the smallest `maxJointDistanceSq(reorient(a, r), b)` over the
 * head-aligned reorientations `isReoriented` tries (m²). 0 for identical poses; at most
 * `ENDPOINT_TOLERANCE` exactly when `isReoriented` matches (ignoring its head-distance shortcut).
 */
export function reorientedDistanceSq(a: Readonly<Pose>, b: Readonly<Pose>): number {
  let best = Number.POSITIVE_INFINITY;
  for (const r of candidateReorientations(a, b)) best = Math.min(best, maxJointDistanceSq(reorient(a, r), b));
  return best;
}
