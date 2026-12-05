import {
  type Endpoint,
  type GrappleMapDb,
  type GrappleMapNode,
  type GrappleMapTransition,
  JOINT_COUNT,
  JOINT_NAMES,
  type Pose,
  type Step,
} from "./types.ts";

export const SUPPORTED_FORMAT_VERSION = 1;

export class GrappleMapFormatError extends Error {
  override name = "GrappleMapFormatError";
}

type Json = Record<string, unknown>;

function fail(path: string, what: string): never {
  throw new GrappleMapFormatError(`grapplemap.json: ${path}: ${what}`);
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

function strings(v: unknown, path: string): string[] {
  const a = arr(v, path);
  a.forEach((s, i) => {
    if (typeof s !== "string") fail(`${path}[${i}]`, "expected a string");
  });
  return a as string[];
}

function checkPose(v: unknown, path: string): Pose {
  const players = arr(v, path);
  if (players.length !== 2) fail(path, "expected 2 players");
  players.forEach((pl, p) => {
    const joints = arr(pl, `${path}[${p}]`);
    if (joints.length !== JOINT_COUNT) fail(`${path}[${p}]`, `expected ${JOINT_COUNT} joints`);
    joints.forEach((j, k) => {
      const xyz = arr(j, `${path}[${p}][${k}]`);
      if (xyz.length !== 3) fail(`${path}[${p}][${k}]`, "expected [x, y, z]");
      for (let c = 0; c < 3; c++) num(xyz[c], `${path}[${p}][${k}][${c}]`);
    });
  });
  return v as Pose;
}

function checkSteps(v: unknown, path: string, transitionCount: number): Step[] {
  const a = arr(v, path);
  a.forEach((s, i) => {
    const o = obj(s, `${path}[${i}]`);
    const t = int(o.transition, `${path}[${i}].transition`);
    if (t < 0 || t >= transitionCount) fail(`${path}[${i}].transition`, "out of range");
    bool(o.reverse, `${path}[${i}].reverse`);
  });
  return a as Step[];
}

function checkEndpoint(v: unknown, path: string, nodeCount: number): Endpoint {
  const o = obj(v, path);
  const n = int(o.node, `${path}.node`);
  if (n < 0 || n >= nodeCount) fail(`${path}.node`, "out of range");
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

/**
 * Validate a parsed grapplemap.json document and return it typed. Checks the format marker and
 * version, and the structure of every node and transition (pose shapes, index ranges, ids).
 * Unknown keys are allowed (format rule: new fields can be added without a version bump).
 */
export function parseGrappleMap(value: unknown): GrappleMapDb {
  const root = obj(value, "$");
  if (root.format !== "grapplemap") fail("$.format", `expected "grapplemap", got ${JSON.stringify(root.format)}`);
  if (root.format_version !== SUPPORTED_FORMAT_VERSION)
    fail("$.format_version", `unsupported version ${JSON.stringify(root.format_version)} (supported: 1)`);
  if (typeof root.db_md5 !== "string") fail("$.db_md5", "expected a string");

  const joints = strings(root.joints, "$.joints");
  if (joints.length !== JOINT_COUNT || joints.some((j, i) => j !== JOINT_NAMES[i]))
    fail("$.joints", "unexpected joint names/order");
  strings(root.tags, "$.tags");

  const nodes = arr(root.nodes, "$.nodes");
  const transitions = arr(root.transitions, "$.transitions");

  nodes.forEach((n, i) => {
    const p = `$.nodes[${i}]`;
    const o = obj(n, p);
    if (o.id !== i) fail(`${p}.id`, `expected ${i}`);
    if (o.name !== null && typeof o.name !== "string") fail(`${p}.name`, "expected a string or null");
    strings(o.description, `${p}.description`);
    strings(o.tags, `${p}.tags`);
    strings(o.properties, `${p}.properties`);
    if (o.line_nr !== null) int(o.line_nr, `${p}.line_nr`);
    checkSteps(o.incoming, `${p}.incoming`, transitions.length);
    checkSteps(o.outgoing, `${p}.outgoing`, transitions.length);
    checkPose(o.pose, `${p}.pose`);
  });

  transitions.forEach((t, i) => {
    const p = `$.transitions[${i}]`;
    const o = obj(t, p);
    if (o.id !== i) fail(`${p}.id`, `expected ${i}`);
    if (typeof o.name !== "string") fail(`${p}.name`, "expected a string");
    strings(o.description, `${p}.description`);
    strings(o.tags, `${p}.tags`);
    strings(o.properties, `${p}.properties`);
    bool(o.detailed, `${p}.detailed`);
    bool(o.bidirectional, `${p}.bidirectional`);
    int(o.line_nr, `${p}.line_nr`);
    checkEndpoint(o.from, `${p}.from`, nodes.length);
    checkEndpoint(o.to, `${p}.to`, nodes.length);
    const frames = arr(o.frames, `${p}.frames`);
    if (frames.length < 2) fail(`${p}.frames`, "expected at least 2 frames");
    frames.forEach((f, k) => {
      checkPose(f, `${p}.frames[${k}]`);
    });
  });

  return root as unknown as GrappleMapDb;
}

export interface LoadOptions {
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

/** Fetch and validate grapplemap.json. */
export async function loadGrappleMap(url: string | URL, options: LoadOptions = {}): Promise<GrappleMapDb> {
  const f = options.fetch ?? fetch;
  const res = await f(url, options.signal ? { signal: options.signal } : undefined);
  if (!res.ok) throw new Error(`Failed to load ${String(url)}: HTTP ${res.status}`);
  return parseGrappleMap(await res.json());
}

/** Convenience lookups (throw on bad ids instead of returning undefined). */
export function getNode(db: GrappleMapDb, id: number): GrappleMapNode {
  const n = db.nodes[id];
  if (!n) throw new RangeError(`No node ${id}`);
  return n;
}

export function getTransition(db: GrappleMapDb, id: number): GrappleMapTransition {
  const t = db.transitions[id];
  if (!t) throw new RangeError(`No transition ${id}`);
  return t;
}
