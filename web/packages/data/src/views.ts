// Views and camera presets, as data. Ports of src/headings.hpp, the view controls in
// src/gm.js / src/search.js, and the cameras in src/images.cpp and src/graphdisplay.js (the
// legacy pages and mkpospages, removed from this fork; see the git history).
//
// Coordinates are the database's own (right-handed, y up), the same as the native C++ renderer
// and the mkpospages thumbnails. Note: the legacy Babylon pages feed them to a left-handed
// engine, so those pages show every position mirrored relative to this.

import { mirrorPose, poseHeadHeight } from "./pose.ts";
import { Joint, type Pose, type Vec3 } from "./types.ts";

/** Camera heading: 0 = N, 1 = E, 2 = S, 3 = W (src/headings.hpp). */
export type Heading = 0 | 1 | 2 | 3;

/** A fixed view: which side the camera looks from, and whether the scene is mirrored. */
export interface View {
  heading: Heading;
  mirror: boolean;
}

/** Legacy view codes: "nesw" (unmirrored) / "NESW" (mirrored), as in thumbnail file names. */
export type ViewCode = "n" | "e" | "s" | "w" | "N" | "E" | "S" | "W";

/** The search page's default view (`[1, false]`, i.e. "e"). */
export const DEFAULT_VIEW: Readonly<View> = Object.freeze({ heading: 1, mirror: false });

export const ALL_VIEWS: readonly Readonly<View>[] = Object.freeze(
  ([0, 1, 2, 3] as const).flatMap((heading) => [
    Object.freeze({ heading, mirror: false }),
    Object.freeze({ heading, mirror: true }),
  ]),
);

export function viewCode(v: Readonly<View>): ViewCode {
  return (v.mirror ? "NESW" : "nesw")[v.heading] as ViewCode;
}

export function parseViewCode(code: string): View | null {
  const i = "nesw".indexOf(code.toLowerCase());
  if (code.length !== 1 || i < 0) return null;
  return { heading: i as Heading, mirror: code !== code.toLowerCase() };
}

export function rotateViewLeft(v: Readonly<View>): View {
  return { heading: ((v.heading + 3) % 4) as Heading, mirror: v.mirror };
}

export function rotateViewRight(v: Readonly<View>): View {
  return { heading: ((v.heading + 1) % 4) as Heading, mirror: v.mirror };
}

/** "⇄": mirror left/right as seen from the camera (gm.js `view_mirror_x`). */
export function mirrorViewX(v: Readonly<View>): View {
  return {
    heading: (v.heading % 2 === 0 ? v.heading : (v.heading + 2) % 4) as Heading,
    mirror: !v.mirror,
  };
}

/** "⇅": mirror front/back (gm.js `view_mirror_y`). */
export function mirrorViewY(v: Readonly<View>): View {
  return rotateViewRight(mirrorViewX(rotateViewLeft(v)));
}

/** Apply a view's mirroring to a pose (the heading is a camera property, see `viewCamera`). */
export function applyViewToPose(pose: Readonly<Pose>, v: Readonly<View>): Pose {
  return v.mirror ? mirrorPose(pose) : [pose[0], pose[1]];
}

export interface CameraPreset {
  /** Camera position in world coordinates (m). */
  position: Vec3;
  /** Look-at point (m). */
  target: Vec3;
  /** Vertical field of view, degrees. */
  fov: number;
  near: number;
  far: number;
}

/** Fixed-view camera parameters (src/images.cpp transition videos and src/camera.hpp). */
export const VIEW_CAMERA = Object.freeze({
  fov: 45,
  distance: 2.25,
  basePitch: 0.6,
  near: 0.01,
  far: 15,
});

/**
 * Camera for a fixed view of a pose (or of an animation, using its highest head): looks at
 * the origin from the view's heading, raised and pulled up for standing positions. Expects the
 * pose centred at x = z = 0 (see `playbackFrames`). `headHeight` defaults to `poseHeadHeight`.
 */
export function viewCamera(v: Readonly<View>, headHeight: number): CameraPreset {
  const ymax = Math.max(0.8, headHeight);
  const yaw = (v.heading * Math.PI) / 2;
  const elevation = VIEW_CAMERA.basePitch - (ymax - 0.6) / 2;
  const target: Vec3 = [0, ymax - 0.57, 0];
  const r = VIEW_CAMERA.distance * Math.cos(elevation);
  const h = VIEW_CAMERA.distance * Math.sin(elevation);
  return {
    position: [target[0] - Math.sin(yaw) * r, target[1] + h, target[2] + Math.cos(yaw) * r],
    target,
    fov: VIEW_CAMERA.fov,
    near: VIEW_CAMERA.near,
    far: VIEW_CAMERA.far,
  };
}

/**
 * The camera heading that puts `player` (0 = red, 1 = blue) nearest the viewer, compared with the
 * other player, for a pose as shown (centred, see `viewCamera`; mirror it first for a mirrored
 * view). Used so that "you" are in front ("I'm playing Top/Bottom"). Ties go to the lower heading.
 */
export function nearestHeading(pose: Readonly<Pose>, player: 0 | 1): Heading {
  const core = (p: 0 | 1) => pose[p][Joint.Core] as Vec3;
  const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const head = poseHeadHeight(pose);
  let best: Heading = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const h of [0, 1, 2, 3] as const) {
    const cam = viewCamera({ heading: h, mirror: false }, head).position;
    const score = dist(cam, core(player === 0 ? 1 : 0)) - dist(cam, core(player));
    if (score > bestScore + 1e-9) {
      best = h;
      bestScore = score;
    }
  }
  return best;
}

/** Highest head over a set of poses (at least 0.8 m), for framing an animation. */
export function framesHeadHeight(frames: readonly Readonly<Pose>[]): number {
  let m = 0.8;
  for (const f of frames) m = Math.max(m, poseHeadHeight(f));
  return m;
}

/** Orbit limits of the legacy interactive (Babylon ArcRotateCamera) view, in metres. */
export const ORBIT_LIMITS = Object.freeze({ minDistance: 1, maxDistance: 4, maxPolarAngle: Math.PI / 2 });
