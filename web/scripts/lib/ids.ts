// Stable ids for GrappleMap positions and transitions (doc/json-format.md "Stable ids").
//
// The ids live in <repo>/data/ids.json, are minted once and committed. `reidentify` carries them
// over to a new revision of GrappleMap.txt: it matches the new graph's positions and transitions
// to the previous map's entries (by pose up to reorientation, name, frames and endpoints), keeps
// the ids of matches, mints ids for new entities and retires (never reuses) the ids of removed
// ones. On an unchanged database it is a no-op.
//
// <repo>/data/legacy-index.json is the frozen alias table: file-order indices of the database the
// old index-based URLs and grapplemap.json v1 referred to → stable ids. It is written once.

import { createHash } from "node:crypto";
import {
  decodePose,
  encodeCompactPose,
  type GraphData,
  isReoriented,
  normalizeDescription,
  type Pose,
  reorientedDistanceSq,
} from "../../packages/data/src/index.ts";

/** Crockford base32, lowercase: digits and letters without i, l, o, u. */
export const ID_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
export const ID_LENGTH = 8;

/** Second matching pass for poses that moved more than the endpoint tolerance (m², per joint). */
export const LOOSE_POSE_TOLERANCE = 0.01;
/** Max reorientation-invariant distance of the middle frames for transitions matched without their frames. */
export const LOOSE_FRAME_TOLERANCE = 0.04;
/** Transition name that marks an unnamed intermediate step; never used for name matching. */
const ANONYMOUS_TRANSITION = "...";

export function sha256Hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export function md5Hex(s: string | Uint8Array): string {
  return createHash("md5").update(s).digest("hex");
}

function base32(bytes: Uint8Array, length: number): string {
  let out = "";
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5 && out.length < length) {
      out += ID_ALPHABET[(acc >> (bits - 5)) & 31];
      bits -= 5;
    }
    acc &= (1 << bits) - 1;
    if (out.length === length) break;
  }
  return out;
}

/**
 * Mint an id (position, transition or detail label) from content: prefix + base32 of SHA-256(kind + content). Deterministic; on a
 * collision with a `taken` id (live, retired or legacy) a counter is appended to the content.
 */
export function mintId(prefix: "p" | "t" | "l", content: string, taken: ReadonlySet<string>): string {
  const kind = prefix === "p" ? "position" : prefix === "t" ? "transition" : "label";
  for (let n = 0; ; n++) {
    const digest = createHash("sha256")
      .update(`grapplemap-${kind}\n${content}${n === 0 ? "" : `\n#${n}`}`)
      .digest();
    const id = `${prefix}_${base32(digest, ID_LENGTH)}`;
    if (!taken.has(id)) return id;
  }
}

// ── files ───────────────────────────────────────────────────────────────────────────────────

export interface IdsPosition {
  id: string;
  /** Display name (null = unnamed position). */
  name: string | null;
  /** The position's pose, base62 (as in the export). */
  pose: string;
}

export interface IdsTransition {
  id: string;
  name: string;
  from: string;
  to: string;
  frame_count: number;
  /** First 16 hex digits of SHA-256 over the encoded frames joined with newlines. */
  frames_hash: string;
  /** The middle keyframe (index floor(n/2)), base62: a cheap fingerprint for fuzzy matching. */
  mid: string;
}

export interface Retired<T> {
  entry: T;
  /** db_md5 of the first database revision without it. */
  retired_in: string;
}

export interface IdsFile {
  format: "grapplemap-ids";
  format_version: 1;
  /** MD5 of the GrappleMap.txt these ids were reconciled with; the export requires it to match. */
  db_md5: string;
  /** In export order. */
  positions: IdsPosition[];
  transitions: IdsTransition[];
  retired: { positions: Retired<IdsPosition>[]; transitions: Retired<IdsTransition>[] };
}

export interface LegacyIndexFile {
  format: "grapplemap-legacy-index";
  format_version: 1;
  /** The database the indices refer to (grapplemap.json v1 and the pre-v2 URLs). */
  db_md5: string;
  /** positions[i] = stable id of v1 node i; transitions[i] = stable id of v1 transition i. */
  positions: string[];
  transitions: string[];
}

function line(v: unknown): string {
  return JSON.stringify(v);
}

/** Serialize with one entry per line, so diffs show which entities changed. */
export function formatIdsFile(f: IdsFile): string {
  const list = (xs: unknown[]) => (xs.length === 0 ? "[]" : `[\n    ${xs.map(line).join(",\n    ")}\n  ]`);
  return `{
  "format": ${line(f.format)},
  "format_version": ${f.format_version},
  "db_md5": ${line(f.db_md5)},
  "positions": ${list(f.positions)},
  "transitions": ${list(f.transitions)},
  "retired": {
    "positions": ${list(f.retired.positions).replaceAll("\n", "\n  ")},
    "transitions": ${list(f.retired.transitions).replaceAll("\n", "\n  ")}
  }
}
`;
}

export function formatLegacyIndexFile(f: LegacyIndexFile): string {
  const chunks = (xs: string[]) => {
    const rows: string[] = [];
    for (let i = 0; i < xs.length; i += 8)
      rows.push(
        xs
          .slice(i, i + 8)
          .map(line)
          .join(", "),
      );
    return `[\n    ${rows.join(",\n    ")}\n  ]`;
  };
  return `{
  "format": ${line(f.format)},
  "format_version": ${f.format_version},
  "db_md5": ${line(f.db_md5)},
  "positions": ${chunks(f.positions)},
  "transitions": ${chunks(f.transitions)}
}
`;
}

export function parseIdsFile(text: string): IdsFile {
  const f = JSON.parse(text) as IdsFile;
  if (f.format !== "grapplemap-ids" || f.format_version !== 1) throw new Error("not a grapplemap-ids v1 file");
  return f;
}

export function parseLegacyIndexFile(text: string): LegacyIndexFile {
  const f = JSON.parse(text) as LegacyIndexFile;
  if (f.format !== "grapplemap-legacy-index" || f.format_version !== 1)
    throw new Error("not a grapplemap-legacy-index v1 file");
  return f;
}

// ── fingerprints ────────────────────────────────────────────────────────────────────────────

export function framesHash(frames: readonly Pose[]): string {
  return sha256Hex(frames.map(encodeCompactPose).join("\n")).slice(0, 16);
}

interface PositionPrint {
  name: string | null;
  pose: string;
}

interface TransitionPrint {
  name: string;
  /** Indices into the graph's positions. */
  from: number;
  to: number;
  frame_count: number;
  frames_hash: string;
  mid: string;
  frames: string[];
}

function fingerprints(graph: GraphData): { positions: PositionPrint[]; transitions: TransitionPrint[] } {
  return {
    positions: graph.positions.map((p) => ({
      name: normalizeDescription(p.description).name,
      pose: encodeCompactPose(p.pose),
    })),
    transitions: graph.transitions.map((t) => {
      const frames = t.frames.map(encodeCompactPose);
      return {
        name: normalizeDescription(t.description).name ?? "",
        from: t.from.position,
        to: t.to.position,
        frame_count: t.frames.length,
        frames_hash: sha256Hex(frames.join("\n")).slice(0, 16),
        mid: frames[Math.floor(frames.length / 2)] as string,
        frames,
      };
    }),
  };
}

// ── matching ────────────────────────────────────────────────────────────────────────────────

/**
 * Greedy matching pass: every (old, new) pair that `score` accepts (non-null), best score first
 * (ties: lower new index, then lower old index), among entries both still unmatched.
 */
function matchPass(
  oldCount: number,
  newCount: number,
  oldTaken: boolean[],
  newToOld: (number | undefined)[],
  score: (o: number, n: number) => number | null,
): void {
  const pairs: [number, number, number][] = [];
  for (let n = 0; n < newCount; n++) {
    if (newToOld[n] !== undefined) continue;
    for (let o = 0; o < oldCount; o++) {
      if (oldTaken[o]) continue;
      const s = score(o, n);
      if (s !== null) pairs.push([s, n, o]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  for (const [, n, o] of pairs) {
    if (newToOld[n] !== undefined || oldTaken[o]) continue;
    newToOld[n] = o;
    oldTaken[o] = true;
  }
}

export interface ChangeReport {
  db_md5: { from: string | null; to: string };
  positions: { kept: number; changed: string[]; minted: string[]; retired: string[] };
  transitions: { kept: number; changed: string[]; minted: string[]; retired: string[] };
}

export function formatReport(r: ChangeReport): string {
  const section = (what: string, s: ChangeReport["positions"]) => {
    const lines = [
      `${what}: ${s.kept} kept unchanged, ${s.changed.length} kept with changes, ${s.minted.length} new, ${s.retired.length} retired`,
    ];
    for (const c of s.changed) lines.push(`  ~ ${c}`);
    for (const c of s.minted) lines.push(`  + ${c}`);
    for (const c of s.retired) lines.push(`  - ${c}`);
    return lines.join("\n");
  };
  return [
    `db_md5 ${r.db_md5.from ?? "(none)"} -> ${r.db_md5.to}`,
    section("positions", r.positions),
    section("transitions", r.transitions),
  ].join("\n");
}

const label = (id: string, name: string | null) => `${id} ${JSON.stringify(name ?? "(unnamed)")}`;

/**
 * Carry ids over from `prev` (null: mint everything) to `graph`, the database with MD5 `dbMd5`.
 * `reserved` are ids that must never be minted (e.g. the legacy table's).
 */
export function reidentify(
  prev: IdsFile | null,
  graph: GraphData,
  dbMd5: string,
  reserved: Iterable<string> = [],
): { ids: IdsFile; report: ChangeReport } {
  const fp = fingerprints(graph);
  const oldP = prev?.positions ?? [];
  const oldT = prev?.transitions ?? [];
  const taken = new Set<string>(reserved);
  for (const x of [...oldP, ...oldT]) taken.add(x.id);
  for (const r of [...(prev?.retired.positions ?? []), ...(prev?.retired.transitions ?? [])]) taken.add(r.entry.id);

  // Positions.
  const oldPoses: (Pose | undefined)[] = [];
  const oldPose = (o: number): Pose => {
    oldPoses[o] ??= graphPose((oldP[o] as IdsPosition).pose);
    return oldPoses[o];
  };
  const newPose = (n: number): Pose => (graph.positions[n] as { pose: Pose }).pose;
  const pTaken = oldP.map(() => false);
  const pMatch: (number | undefined)[] = fp.positions.map(() => undefined);
  const samePositionName = (o: number, n: number) => {
    const name = fp.positions[n]?.name;
    return name != null && oldP[o]?.name === name;
  };
  const exact = (o: number, n: number) => oldP[o]?.pose === fp.positions[n]?.pose;
  const within = (o: number, n: number) => isReoriented(oldPose(o), newPose(n)) !== null;
  const distance = (o: number, n: number) => reorientedDistanceSq(oldPose(o), newPose(n));
  // Named positions follow their name first (a named position whose pose was edited keeps its id,
  // even though the transitions that ended there now create an unnamed position at the old pose).
  // 1. same name, same pose (up to reorientation)
  matchPass(oldP.length, fp.positions.length, pTaken, pMatch, (o, n) =>
    samePositionName(o, n) && (exact(o, n) || within(o, n)) ? distance(o, n) : null,
  );
  // 2. same name, pose edited
  matchPass(oldP.length, fp.positions.length, pTaken, pMatch, (o, n) =>
    samePositionName(o, n) ? distance(o, n) : null,
  );
  // 3. identical pose (renamed, or named <-> unnamed)
  matchPass(oldP.length, fp.positions.length, pTaken, pMatch, (o, n) => (exact(o, n) ? 0 : null));
  // 4. the same pose up to reorientation, within the database's own tolerance
  matchPass(oldP.length, fp.positions.length, pTaken, pMatch, (o, n) => (within(o, n) ? distance(o, n) : null));
  // 5. a nearby pose (e.g. unnamed positions whose transition endpoint was edited)
  matchPass(oldP.length, fp.positions.length, pTaken, pMatch, (o, n) => {
    const d = distance(o, n);
    return d <= LOOSE_POSE_TOLERANCE ? d : null;
  });

  const report: ChangeReport = {
    db_md5: { from: prev?.db_md5 ?? null, to: dbMd5 },
    positions: { kept: 0, changed: [], minted: [], retired: [] },
    transitions: { kept: 0, changed: [], minted: [], retired: [] },
  };

  const positions: IdsPosition[] = fp.positions.map((p, n) => {
    const o = pMatch[n];
    const old = o === undefined ? undefined : oldP[o];
    if (!old) {
      const id = mintId("p", p.pose, taken);
      taken.add(id);
      report.positions.minted.push(label(id, p.name));
      return { id, name: p.name, pose: p.pose };
    }
    const what: string[] = [];
    if (old.name !== p.name) what.push(`renamed from ${JSON.stringify(old.name)}`);
    if (old.pose !== p.pose)
      what.push(`pose moved ${Math.sqrt(reorientedDistanceSq(oldPose(o as number), newPose(n))).toFixed(3)} m`);
    if (what.length > 0) report.positions.changed.push(`${label(old.id, p.name)}: ${what.join(", ")}`);
    else report.positions.kept++;
    return { id: old.id, name: p.name, pose: p.pose };
  });
  const positionId = (n: number) => (positions[n] as IdsPosition).id;

  // Transitions (endpoints compared by id, i.e. after the positions were matched).
  const tTaken = oldT.map(() => false);
  const tMatch: (number | undefined)[] = fp.transitions.map(() => undefined);
  const newFrom = (n: number) => positionId((fp.transitions[n] as TransitionPrint).from);
  const newTo = (n: number) => positionId((fp.transitions[n] as TransitionPrint).to);
  const sameEnds = (o: number, n: number) => oldT[o]?.from === newFrom(n) && oldT[o]?.to === newTo(n);
  const oneEnd = (o: number, n: number) => oldT[o]?.from === newFrom(n) || oldT[o]?.to === newTo(n);
  const named = (n: number) => fp.transitions[n]?.name !== ANONYMOUS_TRANSITION;
  const sameName = (o: number, n: number) => oldT[o]?.name === fp.transitions[n]?.name;
  const midDistance = (o: number, n: number) =>
    reorientedDistanceSq(
      graphPose((oldT[o] as IdsTransition).mid),
      graphPose((fp.transitions[n] as TransitionPrint).mid),
    );
  const countDiff = (o: number, n: number) =>
    Math.abs((oldT[o]?.frame_count ?? 0) - (fp.transitions[n]?.frame_count ?? 0));
  // 1. identical frames (renames, retags, moved endpoints' ids)
  matchPass(oldT.length, fp.transitions.length, tTaken, tMatch, (o, n) =>
    oldT[o]?.frames_hash === fp.transitions[n]?.frames_hash
      ? (sameName(o, n) ? 0 : 1) + (sameEnds(o, n) ? 0 : 2)
      : null,
  );
  // 2. same endpoints and name (frames edited)
  matchPass(oldT.length, fp.transitions.length, tTaken, tMatch, (o, n) =>
    sameEnds(o, n) && sameName(o, n) ? countDiff(o, n) + midDistance(o, n) : null,
  );
  // 3. same endpoints, similar middle frame (renamed and edited)
  matchPass(oldT.length, fp.transitions.length, tTaken, tMatch, (o, n) => {
    if (!sameEnds(o, n)) return null;
    const d = midDistance(o, n);
    return d <= LOOSE_FRAME_TOLERANCE ? d : null;
  });
  // 4. same (real) name, one endpoint the same, similar middle frame
  matchPass(oldT.length, fp.transitions.length, tTaken, tMatch, (o, n) => {
    if (!named(n) || !sameName(o, n) || !oneEnd(o, n)) return null;
    const d = midDistance(o, n);
    return d <= LOOSE_FRAME_TOLERANCE ? d : null;
  });

  const transitions: IdsTransition[] = fp.transitions.map((t, n) => {
    const entry = (id: string): IdsTransition => ({
      id,
      name: t.name,
      from: newFrom(n),
      to: newTo(n),
      frame_count: t.frame_count,
      frames_hash: t.frames_hash,
      mid: t.mid,
    });
    const o = tMatch[n];
    const old = o === undefined ? undefined : oldT[o];
    if (!old) {
      const id = mintId("t", t.frames.join("\n"), taken);
      taken.add(id);
      report.transitions.minted.push(label(id, t.name));
      return entry(id);
    }
    const e = entry(old.id);
    const what: string[] = [];
    if (old.name !== e.name) what.push(`renamed from ${JSON.stringify(old.name)}`);
    if (old.frames_hash !== e.frames_hash) what.push("frames changed");
    if (old.from !== e.from || old.to !== e.to) what.push("endpoints changed");
    if (what.length > 0) report.transitions.changed.push(`${label(old.id, e.name)}: ${what.join(", ")}`);
    else report.transitions.kept++;
    return e;
  });

  const retiredP = [...(prev?.retired.positions ?? [])];
  oldP.forEach((p, o) => {
    if (pTaken[o]) return;
    retiredP.push({ entry: p, retired_in: dbMd5 });
    report.positions.retired.push(label(p.id, p.name));
  });
  const retiredT = [...(prev?.retired.transitions ?? [])];
  oldT.forEach((t, o) => {
    if (tTaken[o]) return;
    retiredT.push({ entry: t, retired_in: dbMd5 });
    report.transitions.retired.push(label(t.id, t.name));
  });

  return {
    ids: {
      format: "grapplemap-ids",
      format_version: 1,
      db_md5: dbMd5,
      positions,
      transitions,
      retired: { positions: retiredP, transitions: retiredT },
    },
    report,
  };
}

function graphPose(encoded: string): Pose {
  return decodePose(encoded);
}

/**
 * Check that `ids` describes exactly this database (same MD5, same entities in the same order,
 * same fingerprints). Returns the problems found ([] = consistent).
 */
export function checkIds(ids: IdsFile, graph: GraphData, dbMd5: string): string[] {
  const problems: string[] = [];
  if (ids.db_md5 !== dbMd5)
    problems.push(`data/ids.json is for db_md5 ${ids.db_md5}, GrappleMap.txt is ${dbMd5}: run \`npm run ids\``);
  const fp = fingerprints(graph);
  if (ids.positions.length !== fp.positions.length)
    problems.push(`${ids.positions.length} position ids for ${fp.positions.length} positions`);
  if (ids.transitions.length !== fp.transitions.length)
    problems.push(`${ids.transitions.length} transition ids for ${fp.transitions.length} transitions`);
  if (problems.length > 0) return problems;
  fp.positions.forEach((p, i) => {
    const e = ids.positions[i] as IdsPosition;
    if (e.pose !== p.pose || e.name !== p.name) problems.push(`position ${i} (${e.id}) doesn't match its fingerprint`);
  });
  fp.transitions.forEach((t, i) => {
    const e = ids.transitions[i] as IdsTransition;
    const from = (ids.positions[t.from] as IdsPosition).id;
    const to = (ids.positions[t.to] as IdsPosition).id;
    if (e.frames_hash !== t.frames_hash || e.name !== t.name || e.from !== from || e.to !== to)
      problems.push(`transition ${i} (${e.id}) doesn't match its fingerprint`);
  });
  const all = [...ids.positions, ...ids.transitions].map((x) => x.id);
  if (new Set(all).size !== all.length) problems.push("duplicate ids");
  return problems;
}
