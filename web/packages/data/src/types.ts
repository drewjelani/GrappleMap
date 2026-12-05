// Types for grapplemap.json, format_version 1. The source of truth is doc/json-format.md;
// keep these in sync with it.

export type Vec3 = [x: number, y: number, z: number];

/** One player's joints, `JOINT_COUNT` entries in `JOINT_NAMES` order. */
export type PlayerPose = Vec3[];

/** `pose[player][joint] = [x, y, z]` in metres, y up. Player 0 is red, player 1 blue. */
export type Pose = [player0: PlayerPose, player1: PlayerPose];

export const JOINT_NAMES = [
  "LeftToe",
  "RightToe",
  "LeftHeel",
  "RightHeel",
  "LeftAnkle",
  "RightAnkle",
  "LeftKnee",
  "RightKnee",
  "LeftHip",
  "RightHip",
  "LeftShoulder",
  "RightShoulder",
  "LeftElbow",
  "RightElbow",
  "LeftWrist",
  "RightWrist",
  "LeftHand",
  "RightHand",
  "LeftFingers",
  "RightFingers",
  "Core",
  "Neck",
  "Head",
] as const;

export type JointName = (typeof JOINT_NAMES)[number];

export const JOINT_COUNT = 23;

/** Joint indices by name, e.g. `Joint.Head === 22`. */
export const Joint = Object.fromEntries(JOINT_NAMES.map((n, i) => [n, i])) as {
  readonly [K in JointName]: number;
};

export interface Reorientation {
  mirror: boolean;
  swap_players: boolean;
  /** Radians, rotation about the +y axis. */
  angle: number;
  /** Metres, translation applied after the rotation. */
  offset: Vec3;
}

export interface Endpoint {
  /** Index into `nodes`. */
  node: number;
  reorientation: Reorientation;
}

/** A way to traverse a transition; `reverse` plays it from the last frame to the first. */
export interface Step {
  transition: number;
  reverse: boolean;
}

export interface GrappleMapNode {
  id: number;
  /** `description[0]`, or null for an unnamed node. May contain literal `\n` markers. */
  name: string | null;
  description: string[];
  tags: string[];
  properties: string[];
  /** 0-based index of the first pose line in GrappleMap.txt; null for unnamed nodes. */
  line_nr: number | null;
  incoming: Step[];
  outgoing: Step[];
  pose: Pose;
}

export interface GrappleMapTransition {
  id: number;
  name: string;
  description: string[];
  /** Only the transition's own `tags:` words; see `transitionHasTag` for the search rule. */
  tags: string[];
  properties: string[];
  detailed: boolean;
  bidirectional: boolean;
  line_nr: number;
  from: Endpoint;
  to: Endpoint;
  /** At least 2 keyframes, in playback order. */
  frames: Pose[];
}

export interface GrappleMapJson {
  format: "grapplemap";
  format_version: 1;
  db_md5: string;
  joints: JointName[];
  tags: string[];
  nodes: GrappleMapNode[];
  transitions: GrappleMapTransition[];
}

/** The loaded database. It is the JSON document itself; helpers take it as their first argument. */
export type GrappleMapDb = GrappleMapJson;
