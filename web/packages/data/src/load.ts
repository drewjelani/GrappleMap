import { decodePose } from "./decode.ts";
import {
  type Endpoint,
  type GrappleMapDb,
  type GrappleMapIndexJson,
  JOINT_COUNT,
  JOINT_NAMES,
  type Pose,
  type Position,
  type PositionId,
  type Step,
  type Transition,
  type TransitionId,
} from "./types.ts";

export const SUPPORTED_FORMAT_VERSION = 2;

/** Length of a base62-encoded pose in the export (2 players × 23 joints × 3 coordinates × 2 digits). */
export const ENCODED_POSE_LENGTH = 2 * JOINT_COUNT * 3 * 2;

const ENCODED_POSE_RE = new RegExp(`^[a-zA-Z0-9]{${ENCODED_POSE_LENGTH}}$`);
const POSITION_ID_RE = /^p_[0-9a-hjkmnp-tv-z]{8}$/;
const TRANSITION_ID_RE = /^t_[0-9a-hjkmnp-tv-z]{8}$/;

export function isPositionId(s: string): boolean {
  return POSITION_ID_RE.test(s);
}

export function isTransitionId(s: string): boolean {
  return TRANSITION_ID_RE.test(s);
}

export class GrappleMapFormatError extends Error {
  override name = "GrappleMapFormatError";
}

/** A frames-based helper was called before the transition's frames were loaded (see `ensureFrames`). */
export class FramesNotLoadedError extends Error {
  override name = "FramesNotLoadedError";
  readonly transition: TransitionId;
  constructor(transition: TransitionId) {
    super(`frames of ${transition} are not loaded`);
    this.transition = transition;
  }
}

type Json = Record<string, unknown>;

function fail(path: string, what: string): never {
  throw new GrappleMapFormatError(`${path}: ${what}`);
}

function isObject(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function obj(v: unknown, path: string): Json {
  if (!isObject(v)) fail(path, "expected an object");
  return v;
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, "expected an array");
  return v;
}

function num(v: unknown, path: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) fail(path, "expected a finite number");
  return v;
}

function int(v: unknown, path: string): number {
  if (!Number.isInteger(v)) fail(path, "expected an integer");
  return v as number;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") fail(path, "expected a boolean");
  return v;
}

function str(v: unknown, path: string): string {
  if (typeof v !== "string") fail(path, "expected a string");
  return v;
}

function strOrNull(v: unknown, path: string): string | null {
  return v === null ? null : str(v, path);
}

function strings(v: unknown, path: string): string[] {
  const a = arr(v, path);
  a.forEach((s, i) => {
    str(s, `${path}[${i}]`);
  });
  return a as string[];
}

function encodedPose(v: unknown, path: string): string {
  const s = str(v, path);
  if (!ENCODED_POSE_RE.test(s)) fail(path, `expected ${ENCODED_POSE_LENGTH} base62 digits`);
  return s;
}

function checkSteps(v: unknown, path: string, transitions: ReadonlySet<string>): Step[] {
  const a = arr(v, path);
  a.forEach((s, i) => {
    const o = obj(s, `${path}[${i}]`);
    if (!transitions.has(str(o.transition, `${path}[${i}].transition`)))
      fail(`${path}[${i}].transition`, "unknown transition id");
    bool(o.reverse, `${path}[${i}].reverse`);
  });
  return a as Step[];
}

function checkEndpoint(v: unknown, path: string, positions: ReadonlySet<string>): Endpoint {
  const o = obj(v, path);
  if (!positions.has(str(o.position, `${path}.position`))) fail(`${path}.position`, "unknown position id");
  const r = obj(o.reorientation, `${path}.reorientation`);
  bool(r.mirror, `${path}.reorientation.mirror`);
  bool(r.swap_players, `${path}.reorientation.swap_players`);
  num(r.angle, `${path}.reorientation.angle`);
  const off = arr(r.offset, `${path}.reorientation.offset`);
  if (off.length !== 3) fail(`${path}.reorientation.offset`, "expected [x, y, z]");
  off.forEach((c, i) => {
    num(c, `${path}.reorientation.offset[${i}]`);
  });
  return o as unknown as Endpoint;
}

function checkEntry(o: Json, p: string): void {
  if (o.legacy_index !== null) int(o.legacy_index, `${p}.legacy_index`);
  strings(o.name_lines, `${p}.name_lines`);
  strings(o.tags, `${p}.tags`);
  strings(o.properties, `${p}.properties`);
  strings(o.notes, `${p}.notes`);
  arr(o.references, `${p}.references`).forEach((r, i) => {
    const ro = obj(r, `${p}.references[${i}]`);
    str(ro.text, `${p}.references[${i}].text`);
    str(ro.source, `${p}.references[${i}].source`);
    strOrNull(ro.locator, `${p}.references[${i}].locator`);
    strOrNull(ro.url, `${p}.references[${i}].url`);
  });
}

/**
 * Validate a parsed index.json and return it typed: format marker and version, ids (well-formed,
 * unique, every reference resolves) and the structure of every position and transition.
 * Unknown keys are allowed (format rule: fields can be added without a version bump).
 */
export function parseGrappleMapIndex(value: unknown): GrappleMapIndexJson {
  const root = obj(value, "$");
  if (root.format !== "grapplemap-index")
    fail("$.format", `expected "grapplemap-index", got ${JSON.stringify(root.format)}`);
  if (root.format_version !== SUPPORTED_FORMAT_VERSION)
    fail(
      "$.format_version",
      `unsupported version ${JSON.stringify(root.format_version)} (supported: ${SUPPORTED_FORMAT_VERSION})`,
    );
  str(root.db_md5, "$.db_md5");
  strOrNull(root.revision, "$.revision");
  strOrNull(root.legacy_db_md5, "$.legacy_db_md5");
  const joints = strings(root.joints, "$.joints");
  if (joints.length !== JOINT_COUNT || joints.some((j, i) => j !== JOINT_NAMES[i]))
    fail("$.joints", "unexpected joint names/order");
  strings(root.tags, "$.tags");
  const framesPath = str(obj(root.frames, "$.frames").path, "$.frames.path");
  if (!framesPath.includes("{id}")) fail("$.frames.path", 'expected an "{id}" placeholder');

  const positions = arr(root.positions, "$.positions");
  const transitions = arr(root.transitions, "$.transitions");
  const ids = (list: unknown[], what: string, re: RegExp): Set<string> => {
    const set = new Set<string>();
    list.forEach((x, i) => {
      const id = str(obj(x, `$.${what}[${i}]`).id, `$.${what}[${i}].id`);
      if (!re.test(id)) fail(`$.${what}[${i}].id`, `malformed id ${JSON.stringify(id)}`);
      if (set.has(id)) fail(`$.${what}[${i}].id`, `duplicate id ${id}`);
      set.add(id);
    });
    return set;
  };
  const positionIds = ids(positions, "positions", POSITION_ID_RE);
  const transitionIds = ids(transitions, "transitions", TRANSITION_ID_RE);

  positions.forEach((x, i) => {
    const p = `$.positions[${i}]`;
    const o = obj(x, p);
    checkEntry(o, p);
    strOrNull(o.name, `${p}.name`);
    if (o.line_nr !== null) int(o.line_nr, `${p}.line_nr`);
    checkSteps(o.incoming, `${p}.incoming`, transitionIds);
    checkSteps(o.outgoing, `${p}.outgoing`, transitionIds);
    encodedPose(o.pose, `${p}.pose`);
  });

  transitions.forEach((x, i) => {
    const p = `$.transitions[${i}]`;
    const o = obj(x, p);
    checkEntry(o, p);
    str(o.name, `${p}.name`);
    int(o.line_nr, `${p}.line_nr`);
    for (const k of ["detailed", "bidirectional", "top", "bottom"]) bool(o[k], `${p}.${k}`);
    checkEndpoint(o.from, `${p}.from`, positionIds);
    checkEndpoint(o.to, `${p}.to`, positionIds);
    if (int(o.frame_count, `${p}.frame_count`) < 2) fail(`${p}.frame_count`, "expected at least 2");
    str(o.frames_hash, `${p}.frames_hash`);
  });

  return root as unknown as GrappleMapIndexJson;
}

/** Validate a frames file for `transition` and decode its poses. */
export function parseFramesFile(value: unknown, transition: Pick<Transition, "id" | "frame_count">): Pose[] {
  const root = obj(value, "$");
  if (root.format !== "grapplemap-frames") fail("$.format", `expected "grapplemap-frames"`);
  if (root.format_version !== SUPPORTED_FORMAT_VERSION) fail("$.format_version", "unsupported version");
  if (root.transition !== transition.id) fail("$.transition", `expected ${transition.id}`);
  const frames = arr(root.frames, "$.frames");
  if (frames.length !== transition.frame_count) fail("$.frames", `expected ${transition.frame_count} frames`);
  return frames.map((f, i) => decodePose(encodedPose(f, `$.frames[${i}]`)));
}

/** Loads one transition's keyframes (e.g. by fetching its frames file). */
export type FramesLoader = (transition: Transition) => Promise<Pose[]>;

export interface CreateDbOptions {
  /** Keyframes that are available up front (e.g. in Node, from the frames bundle). */
  preloaded?: ReadonlyMap<TransitionId, Pose[]>;
}

/** Build the in-memory database from a validated index and a way to load frames. */
export function createDb(
  index: GrappleMapIndexJson,
  loadFrames: FramesLoader,
  options: CreateDbOptions = {},
): GrappleMapDb {
  const positions: Position[] = index.positions.map((p, i) => ({ ...p, index: i, pose: decodePose(p.pose) }));
  const transitions: Transition[] = index.transitions.map((t, i) => ({ ...t, index: i }));
  const positionById = new Map(positions.map((p) => [p.id, p]));
  const transitionById = new Map(transitions.map((t) => [t.id, t]));
  const legacyPositions = new Map<number, Position>();
  for (const p of positions) if (p.legacy_index !== null) legacyPositions.set(p.legacy_index, p);
  const legacyTransitions = new Map<number, Transition>();
  for (const t of transitions) if (t.legacy_index !== null) legacyTransitions.set(t.legacy_index, t);

  const loaded = new Map<TransitionId, Pose[]>(options.preloaded ?? []);
  const pending = new Map<TransitionId, Promise<Pose[]>>();

  return {
    format_version: 2,
    db_md5: index.db_md5,
    revision: index.revision,
    legacy_db_md5: index.legacy_db_md5,
    tags: index.tags,
    positions,
    transitions,
    position: (id: PositionId) => positionById.get(id),
    transition: (id: TransitionId) => transitionById.get(id),
    legacyPosition: (i: number) => legacyPositions.get(i),
    legacyTransition: (i: number) => legacyTransitions.get(i),
    loadedFrames: (id: TransitionId) => loaded.get(id),
    frames(id: TransitionId): Promise<Pose[]> {
      const have = loaded.get(id);
      if (have) return Promise.resolve(have);
      const inFlight = pending.get(id);
      if (inFlight) return inFlight;
      const t = transitionById.get(id);
      if (!t) return Promise.reject(new RangeError(`No transition ${id}`));
      const p = loadFrames(t).then(
        (frames) => {
          pending.delete(id);
          if (frames.length !== t.frame_count) throw new GrappleMapFormatError(`${id}: wrong frame count`);
          loaded.set(id, frames);
          return frames;
        },
        (e: unknown) => {
          pending.delete(id); // allow a retry
          throw e;
        },
      );
      pending.set(id, p);
      return p;
    },
  };
}

export interface LoadOptions {
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Aborts loading the index (frame loads are shared and not aborted). */
  signal?: AbortSignal;
  /** Called as index.json arrives, with the (decoded) bytes received so far. */
  onProgress?: (bytes: number) => void;
}

/** A response body as text, reporting the bytes received so far. */
async function readText(res: Response, onProgress: (bytes: number) => void): Promise<string> {
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    parts.push(decoder.decode(value, { stream: true }));
    onProgress(bytes);
  }
  parts.push(decoder.decode());
  return parts.join("");
}

/** URL of a transition's frames file (`frames.path` resolved against the index URL). */
export function framesUrl(indexUrl: string | URL, framesPath: string, t: Pick<Transition, "id" | "frames_hash">): URL {
  return new URL(framesPath.replaceAll("{id}", t.id).replaceAll("{hash}", t.frames_hash), indexUrl);
}

/**
 * Fetch and validate index.json (an absolute URL, or relative to the document). Frames are
 * fetched per transition on first use (`db.frames(id)`, `ensureFrames`).
 */
export async function loadGrappleMap(indexUrl: string | URL, options: LoadOptions = {}): Promise<GrappleMapDb> {
  const f = options.fetch ?? fetch;
  const doc = (globalThis as { document?: { baseURI: string } }).document;
  const base = new URL(indexUrl, doc?.baseURI);
  const res = await f(base, options.signal ? { signal: options.signal } : undefined);
  if (!res.ok) throw new Error(`Failed to load ${base}: HTTP ${res.status}`);
  const onProgress = options.onProgress;
  const index = parseGrappleMapIndex(onProgress ? JSON.parse(await readText(res, onProgress)) : await res.json());
  return createDb(index, async (t) => {
    const url = framesUrl(base, index.frames.path, t);
    const r = await f(url);
    if (!r.ok) throw new Error(`Failed to load ${url}: HTTP ${r.status}`);
    return parseFramesFile(await r.json(), t);
  });
}

/** Load the frames of several transitions in parallel; resolves when all are cached. */
export async function ensureFrames(db: GrappleMapDb, ids: Iterable<TransitionId>): Promise<void> {
  await Promise.all([...new Set(ids)].map((id) => db.frames(id)));
}

/** Lookups that throw on unknown ids instead of returning undefined. */
export function getPosition(db: GrappleMapDb, id: PositionId): Position {
  const p = db.position(id);
  if (!p) throw new RangeError(`No position ${id}`);
  return p;
}

export function getTransition(db: GrappleMapDb, id: TransitionId): Transition {
  const t = db.transition(id);
  if (!t) throw new RangeError(`No transition ${id}`);
  return t;
}

/** A transition's keyframes, which must already be loaded (else `FramesNotLoadedError`). */
export function requireFrames(db: GrappleMapDb, id: TransitionId): Pose[] {
  const f = db.loadedFrames(id);
  if (f) return f;
  getTransition(db, id);
  throw new FramesNotLoadedError(id);
}
