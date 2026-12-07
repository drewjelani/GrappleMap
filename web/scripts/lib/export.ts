// Export format v2 (doc/json-format.md): index.json (everything but the keyframes), one frames file
// per transition, a bundle of all frames for bulk importers, manifest.json, and the detail labels
// (details.json, doc/details-format.md) checked against the database.

import {
  checkDetails,
  checkDetailsAgainstDb,
  createDb,
  createDetails,
  type DetailCheckReport,
  type DetailsFileJson,
  encodeCompactPose,
  type FramesFileJson,
  type GraphData,
  type GrappleMapIndexJson,
  JOINT_NAMES,
  normalizeDescription,
  type PositionJson,
  type Reorientation,
  type TransitionJson,
} from "../../packages/data/src/index.ts";
import { checkIds, type IdsFile, type LegacyIndexFile, sha256Hex } from "./ids.ts";

/** Reorientation angles (radians) and offsets (metres) are rounded to this many decimals. */
export const REORIENTATION_DECIMALS = 6;

function round(x: number): number {
  const f = 10 ** REORIENTATION_DECIMALS;
  return Math.round(x * f) / f + 0; // + 0 turns -0 into 0
}

function roundReorientation(r: Reorientation): Reorientation {
  return {
    mirror: r.mirror,
    swap_players: r.swap_players,
    angle: round(r.angle),
    offset: [round(r.offset[0]), round(r.offset[1]), round(r.offset[2])],
  };
}

/** Where a transition's frames file goes, relative to index.json ("{id}", "{hash}" replaced). */
export const FRAMES_PATH = "frames/{id}.{hash}.json";

export interface FramesBundleJson {
  format: "grapplemap-frames-bundle";
  format_version: 2;
  db_md5: string;
  /** Transition id → encoded keyframes (as in the per-transition files). */
  frames: Record<string, string[]>;
}

export interface ManifestFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface ManifestJson {
  format: "grapplemap-manifest";
  format_version: 2;
  db_md5: string;
  revision: string | null;
  legacy_db_md5: string | null;
  counts: { positions: number; unnamed_positions: number; transitions: number; frames: number; tags: number };
  index: ManifestFile;
  frames_bundle: ManifestFile;
  /** Per-transition frames files: `index.frames.path`; their total size. */
  frames_files: { path: string; count: number; bytes: number };
  /** details.json (doc/details-format.md), if the export has detail labels. */
  details?: ManifestFile & { format_version: number; labels: number; positions: number; transitions: number };
}

export interface ExportResult {
  index: GrappleMapIndexJson;
  manifest: ManifestJson;
  /** Relative path → file contents (index.json, manifest.json, frames-all.json, frames/…, details.json). */
  files: Map<string, string>;
  /** Pose checks of every detail label (doc/details-format.md "Pose checks"); [] without details. */
  detailChecks: DetailCheckReport[];
}

/**
 * Build the v2 export of `graph` (from GrappleMap.txt with MD5 `dbMd5`). `ids` must be reconciled
 * with this database (`checkIds`); `legacy` (the frozen alias table) fills `legacy_index`.
 * `details` (data/details.json, validated with `parseDetailsFile`) must only use ids and keyframes
 * of this database; its labels are pose-checked (`detailChecks`) and written to details.json.
 */
export function buildExport(
  graph: GraphData,
  ids: IdsFile,
  legacy: LegacyIndexFile | null,
  meta: { dbMd5: string; revision: string | null },
  details: DetailsFileJson | null = null,
): ExportResult {
  const problems = checkIds(ids, graph, meta.dbMd5);
  if (problems.length > 0) throw new Error(`ids out of date:\n  ${problems.slice(0, 10).join("\n  ")}`);

  const pid = (i: number) => ids.positions[i]?.id as string;
  const tid = (i: number) => ids.transitions[i]?.id as string;
  const legacyP = new Map((legacy?.positions ?? []).map((id, i) => [id, i]));
  const legacyT = new Map((legacy?.transitions ?? []).map((id, i) => [id, i]));
  const steps = (xs: { transition: number; reverse: boolean }[]) =>
    xs.map((s) => ({ transition: tid(s.transition), reverse: s.reverse }));

  const positions: PositionJson[] = graph.positions.map((p, i) => {
    const d = normalizeDescription(p.description);
    const id = pid(i);
    return {
      id,
      legacy_index: legacyP.get(id) ?? null,
      name: d.name,
      name_lines: d.name_lines,
      tags: d.tags,
      properties: d.properties,
      references: d.references,
      notes: d.notes,
      line_nr: p.line_nr,
      incoming: steps(p.incoming),
      outgoing: steps(p.outgoing),
      pose: encodeCompactPose(p.pose),
    };
  });

  const files = new Map<string, string>();
  const bundle: FramesBundleJson = {
    format: "grapplemap-frames-bundle",
    format_version: 2,
    db_md5: meta.dbMd5,
    frames: {},
  };
  let framesBytes = 0;
  let frameCount = 0;

  const transitions: TransitionJson[] = graph.transitions.map((t, i) => {
    const d = normalizeDescription(t.description);
    const id = tid(i);
    const encoded = t.frames.map(encodeCompactPose);
    // Cache-busting part of the file name: 8 hex digits of the frames' content hash.
    const hash = (ids.transitions[i] as IdsFile["transitions"][number]).frames_hash.slice(0, 8);
    const file: FramesFileJson = { format: "grapplemap-frames", format_version: 2, transition: id, frames: encoded };
    const text = JSON.stringify(file);
    files.set(FRAMES_PATH.replace("{id}", id).replace("{hash}", hash), text);
    framesBytes += Buffer.byteLength(text);
    frameCount += encoded.length;
    bundle.frames[id] = encoded;
    return {
      id,
      legacy_index: legacyT.get(id) ?? null,
      name: d.name ?? "",
      name_lines: d.name_lines,
      tags: d.tags,
      properties: d.properties,
      references: d.references,
      notes: d.notes,
      line_nr: t.line_nr,
      detailed: t.detailed,
      bidirectional: t.bidirectional,
      top: d.properties.includes("top"),
      bottom: d.properties.includes("bottom"),
      from: { position: pid(t.from.position), reorientation: roundReorientation(t.from.reorientation) },
      to: { position: pid(t.to.position), reorientation: roundReorientation(t.to.reorientation) },
      frame_count: t.frames.length,
      frames_hash: hash,
    };
  });

  const tags = new Set<string>();
  for (const x of [...positions, ...transitions]) for (const t of x.tags) tags.add(t);

  const index: GrappleMapIndexJson = {
    format: "grapplemap-index",
    format_version: 2,
    db_md5: meta.dbMd5,
    revision: meta.revision,
    legacy_db_md5: legacy?.db_md5 ?? null,
    joints: [...JOINT_NAMES],
    tags: [...tags].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    frames: { path: FRAMES_PATH },
    positions,
    transitions,
  };

  const describe = (path: string, text: string): ManifestFile => ({
    path,
    bytes: Buffer.byteLength(text),
    sha256: sha256Hex(text),
  });
  const indexText = JSON.stringify(index);
  const bundleText = JSON.stringify(bundle);
  files.set("index.json", indexText);
  files.set("frames-all.json", bundleText);

  const manifest: ManifestJson = {
    format: "grapplemap-manifest",
    format_version: 2,
    db_md5: meta.dbMd5,
    revision: meta.revision,
    legacy_db_md5: index.legacy_db_md5,
    counts: {
      positions: positions.length,
      unnamed_positions: positions.filter((p) => p.name === null).length,
      transitions: transitions.length,
      frames: frameCount,
      tags: index.tags.length,
    },
    index: describe("index.json", indexText),
    frames_bundle: describe("frames-all.json", bundleText),
    frames_files: { path: FRAMES_PATH, count: transitions.length, bytes: framesBytes },
  };
  let detailChecks: DetailCheckReport[] = [];
  if (details) {
    const preloaded = new Map(graph.transitions.map((t, i) => [tid(i), t.frames]));
    const db = createDb(index, () => Promise.reject(new Error("preloaded")), { preloaded });
    const problems = checkDetailsAgainstDb(details, db);
    if (problems.length > 0) throw new Error(`details.json doesn't match the database:\n  ${problems.join("\n  ")}`);
    detailChecks = checkDetails(db, createDetails(details));
    const out: DetailsFileJson = { ...details, db_md5: meta.dbMd5 };
    const text = JSON.stringify(out);
    files.set("details.json", text);
    const labels = detailChecks.length;
    manifest.details = {
      ...describe("details.json", text),
      format_version: details.format_version,
      labels,
      positions: Object.keys(details.positions).length,
      transitions: Object.keys(details.transitions).length,
    };
  }
  files.set("manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);
  return { index, manifest, files, detailChecks };
}
