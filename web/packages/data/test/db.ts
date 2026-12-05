// Test inputs. The v2 database is built in memory from the repo's GrappleMap.txt and data/ids.json
// by the export code (web/scripts/lib/), with every transition's frames preloaded.
// grapplemap.json (v1, from the C++ grapplemap-tojson) is only needed for the parity tests:
// GM_JSON points at it, default <repo>/out/editor-bundle/tojson/grapplemap.json (the editor bundle,
// see doc/dev.md); without it those tests are skipped.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FramesBundleJson } from "../../../scripts/lib/export.ts";
import { dbFromExport, exportRepo } from "../../../scripts/lib/memory.ts";
import {
  buildGraph,
  type GraphData,
  type GrappleMapDb,
  type GrappleMapIndexJson,
  type Pose,
  type Position,
  type Transition,
} from "../src/index.ts";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

export const dbTextPath = `${repoRoot}GrappleMap.txt`;
export const idsPath = `${repoRoot}data/ids.json`;
export const legacyPath = `${repoRoot}data/legacy-index.json`;
export const jsonPath = process.env.GM_JSON ?? `${repoRoot}out/editor-bundle/tojson/grapplemap.json`;
export const haveJson = existsSync(jsonPath);

export function dbText(): string {
  return readFileSync(dbTextPath, "utf8");
}

let graphCache: GraphData | undefined;
export function graph(): GraphData {
  graphCache ??= buildGraph(dbText());
  return graphCache;
}

let exportCache: { index: GrappleMapIndexJson; files: Map<string, string> } | undefined;
/** The v2 export of the repo's database (index + files), as `npm run export` writes it. */
export function exported(): { index: GrappleMapIndexJson; files: Map<string, string> } {
  exportCache ??= exportRepo({}, "test");
  return exportCache;
}

let cached: GrappleMapDb | undefined;
/** The loaded database with all frames preloaded. */
export function db(): GrappleMapDb {
  cached ??= dbFromExport(
    exported().index,
    JSON.parse(exported().files.get("frames-all.json") ?? "{}") as FramesBundleJson,
  );
  return cached;
}

/** Position / transition by export index (test shorthand). */
export function P(i: number): Position {
  const p = db().positions[i];
  if (!p) throw new Error(`no position ${i}`);
  return p;
}

export function T(i: number): Transition {
  const t = db().transitions[i];
  if (!t) throw new Error(`no transition ${i}`);
  return t;
}

/** grapplemap.json v1 (tojson), only the parts the parity tests compare. */
export interface V1Json {
  db_md5: string;
  nodes: {
    id: number;
    name: string | null;
    description: string[];
    tags: string[];
    properties: string[];
    line_nr: number | null;
    incoming: { transition: number; reverse: boolean }[];
    outgoing: { transition: number; reverse: boolean }[];
    pose: Pose;
  }[];
  transitions: {
    id: number;
    name: string;
    description: string[];
    tags: string[];
    properties: string[];
    detailed: boolean;
    bidirectional: boolean;
    line_nr: number;
    from: { node: number; reorientation: Transition["from"]["reorientation"] };
    to: { node: number; reorientation: Transition["to"]["reorientation"] };
    frames: Pose[];
  }[];
}

let v1: V1Json | undefined;
export function v1Json(): V1Json {
  v1 ??= JSON.parse(readFileSync(jsonPath, "utf8")) as V1Json;
  return v1;
}
