// Export format v2 from GrappleMap.txt (doc/json-format.md), no C++ needed.
//
//   node scripts/export.ts [--out <dir>] [--db GrappleMap.txt] [--ids data/ids.json]
//                          [--legacy data/legacy-index.json] [--revision <git sha>]
//
// Writes <dir>/index.json, <dir>/manifest.json, <dir>/frames-all.json and <dir>/frames/*.json
// (the frames directory is replaced). Default --out: <repo>/out/v2. Revision: --revision,
// $GM_REVISION, or `git rev-parse HEAD`. Fails if data/ids.json is not up to date (`npm run ids`).

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { buildGraph } from "../packages/data/src/index.ts";
import { buildExport } from "./lib/export.ts";
import { parseIdsFile, parseLegacyIndexFile } from "./lib/ids.ts";
import { DEFAULT_DB, DEFAULT_IDS, DEFAULT_LEGACY, gitRevision, REPO_ROOT, readDb, readIfExists } from "./lib/repo.ts";

const { values } = parseArgs({
  options: {
    out: { type: "string", default: `${REPO_ROOT}out/v2` },
    db: { type: "string", default: DEFAULT_DB },
    ids: { type: "string", default: DEFAULT_IDS },
    legacy: { type: "string", default: DEFAULT_LEGACY },
    revision: { type: "string" },
  },
});

const db = readDb(values.db);
const idsText = readIfExists(values.ids);
if (idsText === null) throw new Error(`${values.ids} not found: run \`npm run ids\``);
const legacyText = readIfExists(values.legacy);
const result = buildExport(
  buildGraph(db.text),
  parseIdsFile(idsText),
  legacyText === null ? null : parseLegacyIndexFile(legacyText),
  { dbMd5: db.md5, revision: values.revision ?? gitRevision() },
);

rmSync(join(values.out, "frames"), { recursive: true, force: true });
for (const [path, text] of result.files) {
  const full = join(values.out, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KiB`;
const indexText = result.files.get("index.json") ?? "";
const m = result.manifest;
console.log(
  `${values.out}: ${m.counts.positions} positions (${m.counts.unnamed_positions} unnamed), ${m.counts.transitions} transitions, ${m.counts.frames} frames\n` +
    `  index.json ${kb(m.index.bytes)} (gzip ${kb(gzipSync(indexText, { level: 9 }).length)}); ` +
    `frames/ ${m.frames_files.count} files, ${kb(m.frames_files.bytes)}; frames-all.json ${kb(m.frames_bundle.bytes)}`,
);
