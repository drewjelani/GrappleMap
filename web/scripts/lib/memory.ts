// The v2 database in memory (Node): from an export directory, or straight from the repository's
// GrappleMap.txt + data/ids.json + data/legacy-index.json. Every transition's frames are preloaded.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildGraph,
  createDb,
  decodePose,
  type GrappleMapDb,
  type GrappleMapIndexJson,
  parseDetailsFile,
  parseGrappleMapIndex,
} from "../../packages/data/src/index.ts";
import { buildExport, type ExportResult, type FramesBundleJson } from "./export.ts";
import { parseIdsFile, parseLegacyIndexFile } from "./ids.ts";
import { DEFAULT_DB, DEFAULT_DETAILS, DEFAULT_IDS, DEFAULT_LEGACY, readDb, readIfExists } from "./repo.ts";

const noLoader = () => Promise.reject(new Error("all frames are preloaded"));

/** A database from an index and the frames bundle. */
export function dbFromExport(index: GrappleMapIndexJson, bundle: FramesBundleJson): GrappleMapDb {
  const parsed = parseGrappleMapIndex(index);
  const preloaded = new Map(
    parsed.transitions.map((t) => {
      const frames = bundle.frames[t.id];
      if (!frames) throw new Error(`frames bundle has no ${t.id}`);
      return [t.id, frames.map((f) => decodePose(f))];
    }),
  );
  return createDb(parsed, noLoader, { preloaded });
}

/** A database from an export directory (index.json + frames-all.json). */
export function dbFromExportDir(dir: string): GrappleMapDb {
  const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
  return dbFromExport(read("index.json") as GrappleMapIndexJson, read("frames-all.json") as FramesBundleJson);
}

/** The v2 export of the repository's database (or of the given files). */
export function exportRepo(
  paths: { db?: string; ids?: string; legacy?: string; details?: string } = {},
  revision: string | null = null,
): ExportResult {
  const db = readDb(paths.db ?? DEFAULT_DB);
  const ids = readIfExists(paths.ids ?? DEFAULT_IDS);
  if (ids === null) throw new Error("data/ids.json not found: run `npm run ids`");
  const legacy = readIfExists(paths.legacy ?? DEFAULT_LEGACY);
  const details = readIfExists(paths.details ?? DEFAULT_DETAILS);
  return buildExport(
    buildGraph(db.text),
    parseIdsFile(ids),
    legacy === null ? null : parseLegacyIndexFile(legacy),
    { dbMd5: db.md5, revision },
    details === null ? null : parseDetailsFile(JSON.parse(details)),
  );
}

/** The repository's database, exported and loaded in memory. */
export function repoDb(revision: string | null = null): GrappleMapDb {
  const r = exportRepo({}, revision);
  return dbFromExport(r.index, JSON.parse(r.files.get("frames-all.json") ?? "{}") as FramesBundleJson);
}
