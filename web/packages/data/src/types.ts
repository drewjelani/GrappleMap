// Types for the GrappleMap export, format_version 2 (index.json + lazily loaded frames). The
// source of truth is doc/json-format.md; keep these in sync with it.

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

/** Stable position id: "p_" + 8 base32 characters (e.g. "p_k3m9x2qa"). Permanent, never reused. */
export type PositionId = string;
/** Stable transition id: "t_" + 8 base32 characters. Permanent, never reused. */
export type TransitionId = string;

export interface Endpoint {
  position: PositionId;
  /** `frames[0]` (from) or the last frame (to) ≈ `reorient(position.pose, reorientation)`. */
  reorientation: Reorientation;
}

/** A way to traverse a transition; `reverse` plays it from the last frame to the first. */
export interface Step {
  transition: TransitionId;
  reverse: boolean;
}

/** A citation of instructional material (`ref:` lines) or a link found in a description. */
export interface Reference {
  /** The whole reference as written (without the "ref:" prefix). */
  text: string;
  /** What is cited: the text before " @ " (or the whole text). */
  source: string;
  /** Where in it: the text after the first " @ " (a timestamp or page), or null. */
  locator: string | null;
  /** The first http(s) URL in the line, or null. */
  url: string | null;
}

/** Fields shared by positions and transitions (index.json). */
export interface EntryJson {
  /** Index of this entity in grapplemap.json v1 / the legacy URLs (`legacy_db_md5`); null if newer. */
  legacy_index: number | null;
  /** Display lines of the name (the database's literal "\\n" markers split into lines). */
  name_lines: string[];
  /** Words on the `tags:` lines, sorted (byte order), no duplicates. */
  tags: string[];
  /** Words on the `properties:` lines, sorted, no duplicates (flags also exposed as booleans). */
  properties: string[];
  references: Reference[];
  /** Other description lines (free text, `todo:`/`note:` lines), verbatim, blank lines dropped. */
  notes: string[];
}

export interface PositionJson extends EntryJson {
  id: PositionId;
  /** `name_lines` joined with spaces; null for an unnamed position (created by a transition endpoint). */
  name: string | null;
  /** 0-based index of the pose line in GrappleMap.txt; null for unnamed positions. */
  line_nr: number | null;
  incoming: Step[];
  outgoing: Step[];
  /** The pose, base62-encoded (276 characters; see doc/json-format.md "Encoded poses"). */
  pose: string;
}

export interface TransitionJson extends EntryJson {
  id: TransitionId;
  /** `name_lines` joined with spaces ("..." marks an unnamed intermediate step). */
  name: string;
  line_nr: number;
  detailed: boolean;
  bidirectional: boolean;
  /** A move by the top player (`properties: top`). */
  top: boolean;
  /** A move by the bottom player (`properties: bottom`). */
  bottom: boolean;
  from: Endpoint;
  to: Endpoint;
  /** Number of keyframes (at least 2). */
  frame_count: number;
  /** Content hash of the keyframes (16 hex digits); part of the frames file name. */
  frames_hash: string;
}

/** index.json: everything except the transitions' keyframes. */
export interface GrappleMapIndexJson {
  format: "grapplemap-index";
  format_version: 2;
  /** Lowercase hex MD5 of the GrappleMap.txt this was made from. */
  db_md5: string;
  /** Git revision of the GrappleMap repository the export was made from, if known. */
  revision: string | null;
  /** db_md5 of the database the `legacy_index` values (old index-based ids and URLs) refer to. */
  legacy_db_md5: string | null;
  joints: JointName[];
  /** Every tag used by any position or transition; sorted. */
  tags: string[];
  frames: {
    /** Path of a transition's frames file, relative to index.json: "{id}" and "{hash}" are replaced. */
    path: string;
  };
  positions: PositionJson[];
  transitions: TransitionJson[];
}

/** frames/<id>.<hash>.json: one transition's keyframes, base62-encoded poses in playback order. */
export interface FramesFileJson {
  format: "grapplemap-frames";
  format_version: 2;
  transition: TransitionId;
  frames: string[];
}

// ── in memory ──────────────────────────────────────────────────────────────────────────────

export interface Position extends Omit<PositionJson, "pose"> {
  /** Index in `db.positions`. */
  index: number;
  pose: Pose;
}

export interface Transition extends TransitionJson {
  /** Index in `db.transitions`. */
  index: number;
}

/** The loaded database (`loadGrappleMap` / `createDb`). Helpers take it as their first argument. */
export interface GrappleMapDb {
  format_version: 2;
  db_md5: string;
  revision: string | null;
  legacy_db_md5: string | null;
  tags: readonly string[];
  /** In export order (named positions in file order, then unnamed ones). */
  positions: readonly Position[];
  /** In export order (file order). */
  transitions: readonly Transition[];
  position(id: PositionId): Position | undefined;
  transition(id: TransitionId): Transition | undefined;
  /** Resolve an old index-based reference (grapplemap.json v1 ids, legacy URLs). */
  legacyPosition(index: number): Position | undefined;
  legacyTransition(index: number): Transition | undefined;
  /** A transition's keyframes, loaded on first use and cached. */
  frames(id: TransitionId): Promise<Pose[]>;
  /** A transition's keyframes if already loaded, else undefined. */
  loadedFrames(id: TransitionId): Pose[] | undefined;
}
