// Stable ids: carry data/ids.json over to the current GrappleMap.txt (see scripts/lib/ids.ts).
//
//   node scripts/ids.ts [--db GrappleMap.txt] [--ids data/ids.json] [--check] [--init-legacy]
//
// Without --check it updates data/ids.json (keeps matched ids, mints new ones, retires removed
// ones) and prints a change report; on an unchanged database it changes nothing. --check only
// reports and exits 1 if the file would change. --init-legacy writes data/legacy-index.json (the
// frozen index → id alias table) from the current database, once; it refuses to overwrite it.

import { existsSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { buildGraph } from "../packages/data/src/index.ts";
import {
  formatIdsFile,
  formatLegacyIndexFile,
  formatReport,
  parseIdsFile,
  parseLegacyIndexFile,
  reidentify,
} from "./lib/ids.ts";
import { DEFAULT_DB, DEFAULT_IDS, DEFAULT_LEGACY, readDb, readIfExists } from "./lib/repo.ts";

const { values } = parseArgs({
  options: {
    db: { type: "string", default: DEFAULT_DB },
    ids: { type: "string", default: DEFAULT_IDS },
    legacy: { type: "string", default: DEFAULT_LEGACY },
    check: { type: "boolean", default: false },
    "init-legacy": { type: "boolean", default: false },
  },
});

const db = readDb(values.db);
const graph = buildGraph(db.text);
const prevText = readIfExists(values.ids);
const prev = prevText === null ? null : parseIdsFile(prevText);
const legacyText = readIfExists(values.legacy);
const legacy = legacyText === null ? null : parseLegacyIndexFile(legacyText);

const { ids, report } = reidentify(prev, graph, db.md5, [...(legacy?.positions ?? []), ...(legacy?.transitions ?? [])]);
const next = formatIdsFile(ids);
console.log(formatReport(report));

if (values.check) {
  if (next !== prevText) {
    console.error(`${values.ids} is not up to date with ${values.db}: run \`npm run ids\``);
    process.exit(1);
  }
  console.log(`${values.ids}: up to date`);
} else if (next === prevText) {
  console.log(`${values.ids}: unchanged`);
} else {
  writeFileSync(values.ids, next);
  console.log(`${values.ids}: written`);
}

if (values["init-legacy"]) {
  if (existsSync(values.legacy)) {
    console.error(`${values.legacy} exists; the legacy alias table is frozen and never regenerated`);
    process.exit(1);
  }
  writeFileSync(
    values.legacy,
    formatLegacyIndexFile({
      format: "grapplemap-legacy-index",
      format_version: 1,
      db_md5: db.md5,
      positions: ids.positions.map((p) => p.id),
      transitions: ids.transitions.map((t) => t.id),
    }),
  );
  console.log(`${values.legacy}: written for db_md5 ${db.md5}`);
}
