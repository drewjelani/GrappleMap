// The detail layer (doc/details-format.md): sourced, reviewable labels for what the 23-joint
// capsules can't show (grips, hooks, foot inside/outside, head placement), attached to positions
// and to frame intervals of transitions by stable id. data/details.json is the source; the
// export validates it against the database and writes it next to index.json.
//
// Coordinates: a label's sides and player refer to the data as stored. For a position: its pose
// (player 0 = top). For a transition: its keyframes as stored in the frames file, with `player`
// as the role in the transition's `from` position (the role `top`/`bottom` properties use).
// `resolveDetails` maps them to what a player shows (players swapped, mirrored, reversed).

import {
  BODY_REGIONS,
  type BodyRegion,
  DETAIL_STATUSES,
  type DetailStatus,
  GI_TARGETS,
  type GiTarget,
  GRIP_TYPES,
  type GripType,
  HAND_SHAPES,
  type HandShape,
  isKey,
  MODIFIERS,
  type Modifier,
  RELATIONS,
  type Relation,
  SIDES,
  type Side,
  TARGET_OWNERS,
  type TargetOwner,
} from "./detailVocab.ts";
import { getTransition, isPositionId, isTransitionId } from "./load.ts";
import type { Role } from "./roles.ts";
import type { GrappleMapDb, PositionId, TransitionId } from "./types.ts";

export const DETAILS_FORMAT = "grapplemap-details";
export const DETAILS_FORMAT_VERSION = 1;

/** A body part: region plus side (paired regions need a side; midline regions may name one to mean "that side of it"). */
export interface BodyPart {
  region: BodyRegion;
  side?: Side;
}

export type DetailTarget =
  | { kind: "body"; whose: TargetOwner; region: BodyRegion; side?: Side }
  | { kind: "gi"; whose: TargetOwner; garment: GiTarget; side?: Side }
  | { kind: "mat" };

export type DetailSource =
  /** Drafted by an agent from general knowledge (no citation). `agent` names the model/tool. */
  | { kind: "agent-draft"; agent?: string }
  /** From an instructional: title, optional episode/volume, time range in seconds. */
  | { kind: "instructional"; instructional: string; episode?: string | null; t_start: number; t_end: number }
  /** Entered by a person. */
  | { kind: "user"; user?: string }
  /** Proposed by a geometric check (`proposeDetails`). */
  | { kind: "posecode" };

export interface DetailLabel {
  /** Stable label id: "l_" + 8 base32 characters, unique in the file. */
  id: string;
  /** Transitions only: first and last keyframe (0-based, inclusive, as stored). Omitted = all. */
  frames?: [first: number, last: number];
  /** Whose body part: the role in the position (or in the transition's `from` position). */
  player: Role;
  part: BodyPart;
  relation: Relation;
  /** Required for `relation: "grip"`, not allowed otherwise. */
  grip?: GripType;
  /** The hand shape to draw, if not the grip's default. */
  hand_shape?: HandShape;
  target: DetailTarget;
  modifiers?: Modifier[];
  note?: string;
  /** How sure the author is, 0–1. */
  confidence: number;
  source: DetailSource;
  status: DetailStatus;
  /** Optional review record (who, ISO date). */
  review?: { by: string; date: string };
  /** Set when a pose check contradicts the label and the label is kept anyway: the reason. */
  pose_check_override?: string;
}

/** details.json (data/details.json; in the export, with `db_md5` added). */
export interface DetailsFileJson {
  format: typeof DETAILS_FORMAT;
  format_version: typeof DETAILS_FORMAT_VERSION;
  /** The export's database (set by the export; absent in data/details.json). */
  db_md5?: string;
  license?: string;
  positions: Record<PositionId, DetailLabel[]>;
  transitions: Record<TransitionId, DetailLabel[]>;
}

export class DetailsFormatError extends Error {
  override name = "DetailsFormatError";
}

type Json = Record<string, unknown>;

function fail(path: string, what: string): never {
  throw new DetailsFormatError(`${path}: ${what}`);
}

function obj(v: unknown, path: string): Json {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(path, "expected an object");
  return v as Json;
}

function oneOf<T extends object>(table: T, v: unknown, path: string): keyof T & string {
  if (!isKey(table, v))
    fail(path, `unknown value ${JSON.stringify(v)} (expected one of ${Object.keys(table).join(", ")})`);
  return v;
}

function listed<T extends string>(list: readonly T[], v: unknown, path: string): T {
  if (!list.includes(v as T)) fail(path, `expected one of ${list.join(", ")}`);
  return v as T;
}

function str(v: unknown, path: string): string {
  if (typeof v !== "string" || v.trim() === "") fail(path, "expected a non-empty string");
  return v;
}

function num(v: unknown, path: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) fail(path, "expected a finite number");
  return v;
}

const LABEL_ID_RE = /^l_[0-9a-hjkmnp-tv-z]{8}$/;

const LABEL_KEYS = new Set([
  "id",
  "frames",
  "player",
  "part",
  "relation",
  "grip",
  "hand_shape",
  "target",
  "modifiers",
  "note",
  "confidence",
  "source",
  "status",
  "review",
  "pose_check_override",
]);

function checkSide(v: unknown, path: string): Side | undefined {
  return v === undefined ? undefined : listed(SIDES, v, path);
}

function checkPart(v: unknown, path: string): BodyPart {
  const o = obj(v, path);
  const region = oneOf(BODY_REGIONS, o.region, `${path}.region`);
  const side = checkSide(o.side, `${path}.side`);
  if (BODY_REGIONS[region].paired && side === undefined) fail(`${path}.side`, `"${region}" needs a side`);
  return side === undefined ? { region } : { region, side };
}

function checkTarget(v: unknown, path: string): DetailTarget {
  const o = obj(v, path);
  const kind = listed(["body", "gi", "mat"] as const, o.kind, `${path}.kind`);
  if (kind === "mat") return { kind };
  const whose = listed(TARGET_OWNERS, o.whose, `${path}.whose`);
  const side = checkSide(o.side, `${path}.side`);
  if (kind === "gi") {
    const garment = oneOf(GI_TARGETS, o.garment, `${path}.garment`);
    return side === undefined ? { kind, whose, garment } : { kind, whose, garment, side };
  }
  const region = oneOf(BODY_REGIONS, o.region, `${path}.region`);
  if (BODY_REGIONS[region].paired && side === undefined) fail(`${path}.side`, `"${region}" needs a side`);
  return side === undefined ? { kind, whose, region } : { kind, whose, region, side };
}

function checkSource(v: unknown, path: string): DetailSource {
  const o = obj(v, path);
  switch (o.kind) {
    case "agent-draft":
      if (o.agent !== undefined) str(o.agent, `${path}.agent`);
      return o as DetailSource;
    case "user":
      if (o.user !== undefined) str(o.user, `${path}.user`);
      return o as DetailSource;
    case "posecode":
      return { kind: "posecode" };
    case "instructional": {
      str(o.instructional, `${path}.instructional`);
      if (o.episode !== undefined && o.episode !== null) str(o.episode, `${path}.episode`);
      const a = num(o.t_start, `${path}.t_start`);
      const b = num(o.t_end, `${path}.t_end`);
      if (a < 0 || b < a) fail(path, "expected 0 <= t_start <= t_end (seconds)");
      return o as DetailSource;
    }
    default:
      fail(`${path}.kind`, "expected agent-draft, instructional, user or posecode");
  }
}

/** Validate one label (structure and vocabulary only; ids and frames: `checkDetailsAgainstDb`). */
export function parseDetailLabel(v: unknown, path: string, onTransition: boolean): DetailLabel {
  const o = obj(v, path);
  for (const k of Object.keys(o)) if (!LABEL_KEYS.has(k)) fail(`${path}.${k}`, "unknown field");
  const id = str(o.id, `${path}.id`);
  if (!LABEL_ID_RE.test(id)) fail(`${path}.id`, `malformed label id ${JSON.stringify(id)} (l_ + 8 base32)`);
  const label: DetailLabel = {
    id,
    player: listed(["top", "bottom"] as const, o.player, `${path}.player`),
    part: checkPart(o.part, `${path}.part`),
    relation: oneOf(RELATIONS, o.relation, `${path}.relation`),
    target: checkTarget(o.target, `${path}.target`),
    confidence: num(o.confidence, `${path}.confidence`),
    source: checkSource(o.source, `${path}.source`),
    status: listed(DETAIL_STATUSES, o.status, `${path}.status`),
  };
  if (label.confidence < 0 || label.confidence > 1) fail(`${path}.confidence`, "expected 0–1");
  if (o.frames !== undefined) {
    if (!onTransition) fail(`${path}.frames`, "only transition labels have frames");
    const f = o.frames;
    if (!Array.isArray(f) || f.length !== 2 || !f.every((x) => Number.isInteger(x) && x >= 0) || f[0] > f[1])
      fail(`${path}.frames`, "expected [first, last] keyframe indices, first <= last");
    label.frames = [f[0], f[1]];
  }
  if (label.relation === "grip") label.grip = oneOf(GRIP_TYPES, o.grip, `${path}.grip`);
  else if (o.grip !== undefined) fail(`${path}.grip`, 'only for relation "grip"');
  if (o.hand_shape !== undefined) label.hand_shape = oneOf(HAND_SHAPES, o.hand_shape, `${path}.hand_shape`);
  if (label.grip && GRIP_TYPES[label.grip].gi && label.target.kind !== "gi")
    fail(`${path}.grip`, `"${label.grip}" is a gi grip: the target must be a gi target`);
  if (o.modifiers !== undefined) {
    if (!Array.isArray(o.modifiers)) fail(`${path}.modifiers`, "expected an array");
    label.modifiers = o.modifiers.map((m, i) => oneOf(MODIFIERS, m, `${path}.modifiers[${i}]`));
    if (new Set(label.modifiers).size !== label.modifiers.length) fail(`${path}.modifiers`, "duplicates");
  }
  if (o.note !== undefined) label.note = str(o.note, `${path}.note`);
  if (o.review !== undefined) {
    const r = obj(o.review, `${path}.review`);
    label.review = { by: str(r.by, `${path}.review.by`), date: str(r.date, `${path}.review.date`) };
  }
  if (o.pose_check_override !== undefined)
    label.pose_check_override = str(o.pose_check_override, `${path}.pose_check_override`);
  if (label.status === "reviewed" && label.source.kind === "posecode")
    fail(`${path}.status`, "machine proposals can't be reviewed in place: copy them as a user label");
  return label;
}

/**
 * Validate a parsed details.json: format and version, label structure and vocabulary, unique
 * label ids, well-formed entity ids. Unknown top-level keys are allowed (fields can be added
 * without a version bump); unknown label fields are not (they'd be silently lost).
 */
export function parseDetailsFile(value: unknown): DetailsFileJson {
  const root = obj(value, "$");
  if (root.format !== DETAILS_FORMAT) fail("$.format", `expected "${DETAILS_FORMAT}"`);
  if (root.format_version !== DETAILS_FORMAT_VERSION)
    fail("$.format_version", `unsupported version ${JSON.stringify(root.format_version)}`);
  if (root.db_md5 !== undefined) str(root.db_md5, "$.db_md5");
  const ids = new Set<string>();
  const section = <K extends string>(key: "positions" | "transitions", isId: (s: string) => boolean) => {
    const o = obj(root[key], `$.${key}`);
    const out: Record<K, DetailLabel[]> = {} as Record<K, DetailLabel[]>;
    for (const [id, labels] of Object.entries(o)) {
      if (!isId(id)) fail(`$.${key}`, `malformed id ${JSON.stringify(id)}`);
      if (!Array.isArray(labels)) fail(`$.${key}.${id}`, "expected an array of labels");
      out[id as K] = labels.map((l, i) => {
        const label = parseDetailLabel(l, `$.${key}.${id}[${i}]`, key === "transitions");
        if (ids.has(label.id)) fail(`$.${key}.${id}[${i}].id`, `duplicate label id ${label.id}`);
        ids.add(label.id);
        return label;
      });
    }
    return out;
  };
  return {
    ...(root as object),
    format: DETAILS_FORMAT,
    format_version: DETAILS_FORMAT_VERSION,
    positions: section<PositionId>("positions", isPositionId),
    transitions: section<TransitionId>("transitions", isTransitionId),
  };
}

/** Problems with a details file for a given database: unknown ids, frame ranges out of bounds. */
export function checkDetailsAgainstDb(details: DetailsFileJson, db: GrappleMapDb): string[] {
  const problems: string[] = [];
  for (const id of Object.keys(details.positions))
    if (!db.position(id)) problems.push(`positions.${id}: no such position`);
  for (const [id, labels] of Object.entries(details.transitions)) {
    const t = db.transition(id);
    if (!t) {
      problems.push(`transitions.${id}: no such transition`);
      continue;
    }
    for (const l of labels)
      if (l.frames && l.frames[1] >= t.frame_count)
        problems.push(
          `transitions.${id} ${l.id}: frames ${l.frames.join("–")} beyond the last keyframe (${t.frame_count - 1})`,
        );
  }
  return problems;
}

// ── in memory ──────────────────────────────────────────────────────────────────────────────

/** The labels by entity (`createDetails`); `EMPTY_DETAILS` when there are none. */
export interface DetailsDb {
  readonly format_version: number;
  readonly db_md5: string | null;
  position(id: PositionId): readonly DetailLabel[];
  transition(id: TransitionId): readonly DetailLabel[];
  readonly positionIds: ReadonlySet<PositionId>;
  readonly transitionIds: ReadonlySet<TransitionId>;
  /** Number of labels. */
  readonly size: number;
}

export function createDetails(file: DetailsFileJson): DetailsDb {
  const positions = new Map(Object.entries(file.positions).filter(([, l]) => l.length > 0));
  const transitions = new Map(Object.entries(file.transitions).filter(([, l]) => l.length > 0));
  let size = 0;
  for (const l of [...positions.values(), ...transitions.values()]) size += l.length;
  return {
    format_version: file.format_version,
    db_md5: file.db_md5 ?? null,
    position: (id) => positions.get(id) ?? [],
    transition: (id) => transitions.get(id) ?? [],
    positionIds: new Set(positions.keys()),
    transitionIds: new Set(transitions.keys()),
    size,
  };
}

export const EMPTY_DETAILS: DetailsDb = createDetails({
  format: DETAILS_FORMAT,
  format_version: DETAILS_FORMAT_VERSION,
  positions: {},
  transitions: {},
});

/**
 * Fetch and validate details.json (next to index.json in the export) for a loaded database.
 * Labels on ids the database doesn't have are dropped (logged), not fatal: the two files can
 * briefly disagree during a deploy.
 */
export async function loadDetails(
  url: string | URL,
  db: GrappleMapDb,
  options: { fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<DetailsDb> {
  const f = options.fetch ?? fetch;
  const doc = (globalThis as { document?: { baseURI: string } }).document;
  const res = await f(new URL(url, doc?.baseURI), options.signal ? { signal: options.signal } : undefined);
  if (!res.ok) throw new Error(`Failed to load ${url}: HTTP ${res.status}`);
  const file = parseDetailsFile(await res.json());
  for (const id of Object.keys(file.positions)) if (!db.position(id)) delete file.positions[id];
  for (const id of Object.keys(file.transitions)) if (!db.transition(id)) delete file.transitions[id];
  return createDetails(file);
}

/** Which player index holds a role in a transition's stored keyframes (role as in its `from` position). */
export function storedPlayerOfRole(db: GrappleMapDb, transition: TransitionId, role: Role): 0 | 1 {
  const swapped = getTransition(db, transition).from.reorientation.swap_players;
  return (role === "top") !== swapped ? 0 : 1;
}
