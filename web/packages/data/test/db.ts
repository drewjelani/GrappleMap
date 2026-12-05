// Test inputs: GrappleMap.txt from the repo root, and grapplemap.json from grapplemap-tojson.
// GM_JSON points at the JSON; the default is <repo>/out/grapplemap.json (where CI puts the
// Docker `site` build). Without it, the parity tests are skipped locally and fail in CI.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type GrappleMapDb, parseGrappleMap } from "../src/index.ts";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

export const dbTextPath = `${repoRoot}GrappleMap.txt`;
export const jsonPath = process.env.GM_JSON ?? `${repoRoot}out/grapplemap.json`;
export const haveJson = existsSync(jsonPath);

if (!haveJson && process.env.CI) throw new Error(`grapplemap.json not found at ${jsonPath} (set GM_JSON)`);

let cached: GrappleMapDb | undefined;

export function db(): GrappleMapDb {
  cached ??= parseGrappleMap(JSON.parse(readFileSync(jsonPath, "utf8")));
  return cached;
}

export function dbText(): string {
  return readFileSync(dbTextPath, "utf8");
}
