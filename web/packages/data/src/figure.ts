// Stick-figure geometry and colours, as data (the `segments` and `joints` tables in src/gm.js,
// which mirror src/positions.{hpp,cpp}). Renderers draw a sphere per joint and, per visible
// segment, two tapered cylinders: joint radius -> midRadius at the midpoint -> joint radius.

import { Joint } from "./types.ts";

export interface FigureSegment {
  from: number;
  to: number;
  /** Rest length in metres (used by the editor's spring model; informational here). */
  length: number;
  /** Radius at the segment's midpoint. */
  midRadius: number;
  visible: boolean;
}

const J = Joint;

function seg(from: number, to: number, length: number, midRadius: number, visible: boolean): FigureSegment {
  return Object.freeze({ from, to, length, midRadius, visible });
}

export const FIGURE_SEGMENTS: readonly FigureSegment[] = Object.freeze([
  seg(J.LeftToe, J.LeftHeel, 0.23, 0.025, true),
  seg(J.LeftToe, J.LeftAnkle, 0.18, 0.025, true),
  seg(J.LeftHeel, J.LeftAnkle, 0.09, 0.025, true),
  seg(J.LeftAnkle, J.LeftKnee, 0.43, 0.055, true),
  seg(J.LeftKnee, J.LeftHip, 0.43, 0.085, true),
  seg(J.LeftHip, J.Core, 0.27, 0.1, true),
  seg(J.Core, J.LeftShoulder, 0.37, 0.075, true),
  seg(J.LeftShoulder, J.LeftElbow, 0.29, 0.06, true),
  seg(J.LeftElbow, J.LeftWrist, 0.26, 0.03, true),
  seg(J.LeftWrist, J.LeftHand, 0.08, 0.02, true),
  seg(J.LeftHand, J.LeftFingers, 0.08, 0.02, true),
  seg(J.LeftWrist, J.LeftFingers, 0.14, 0.02, false),
  seg(J.RightToe, J.RightHeel, 0.23, 0.025, true),
  seg(J.RightToe, J.RightAnkle, 0.18, 0.025, true),
  seg(J.RightHeel, J.RightAnkle, 0.09, 0.025, true),
  seg(J.RightAnkle, J.RightKnee, 0.43, 0.055, true),
  seg(J.RightKnee, J.RightHip, 0.43, 0.085, true),
  seg(J.RightHip, J.Core, 0.27, 0.1, true),
  seg(J.Core, J.RightShoulder, 0.37, 0.075, true),
  seg(J.RightShoulder, J.RightElbow, 0.29, 0.06, true),
  seg(J.RightElbow, J.RightWrist, 0.27, 0.03, true),
  seg(J.RightWrist, J.RightHand, 0.08, 0.02, true),
  seg(J.RightHand, J.RightFingers, 0.08, 0.02, true),
  seg(J.RightWrist, J.RightFingers, 0.14, 0.02, false),
  seg(J.LeftHip, J.RightHip, 0.23, 0.1, false),
  seg(J.LeftShoulder, J.Neck, 0.175, 0.065, true),
  seg(J.RightShoulder, J.Neck, 0.175, 0.065, true),
  seg(J.Neck, J.Head, 0.165, 0.05, true),
]);

/** Sphere radius per joint (index = joint), metres. */
export const JOINT_RADII: readonly number[] = Object.freeze([
  0.025, 0.025, 0.03, 0.03, 0.03, 0.03, 0.05, 0.05, 0.09, 0.09, 0.08, 0.08, 0.045, 0.045, 0.02, 0.02, 0.02, 0.02, 0.02,
  0.02, 0.1, 0.05, 0.11,
]);

/** Player colours as linear-ish sRGB triples in [0, 1]: red (player 0) and blue (player 1). */
export const PLAYER_COLORS: readonly [readonly [number, number, number], readonly [number, number, number]] =
  Object.freeze([Object.freeze([1, 0, 0] as const), Object.freeze([0.15, 0.15, 1] as const)]);

/** Mat grid: lines every `spacing` m from −extent to +extent (src/gm.js, src/rendering.cpp). */
export const MAT_GRID = Object.freeze({ extent: 3, spacing: 0.5, color: [0.5, 0.5, 0.5] as const });

/** The legacy pages' background (white) and the thumbnails' background. */
export const BACKGROUND_COLOR = Object.freeze([1, 1, 1] as const);
