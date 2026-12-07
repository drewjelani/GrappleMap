// Default locations of the inputs in the repository, and reading them.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { md5Hex } from "./ids.ts";

export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const DEFAULT_DB = `${REPO_ROOT}GrappleMap.txt`;
export const DEFAULT_IDS = `${REPO_ROOT}data/ids.json`;
export const DEFAULT_LEGACY = `${REPO_ROOT}data/legacy-index.json`;
export const DEFAULT_DETAILS = `${REPO_ROOT}data/details.json`;

/** GrappleMap.txt as text, plus the MD5 of its bytes (the export's `db_md5`). */
export function readDb(path: string): { text: string; md5: string } {
  const bytes = readFileSync(path);
  return { text: bytes.toString("utf8"), md5: md5Hex(bytes) };
}

export function readIfExists(path: string): string | null {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

/** $GM_REVISION, else `git rev-parse HEAD` in the repo, else null. */
export function gitRevision(): string | null {
  if (process.env.GM_REVISION) return process.env.GM_REVISION;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}
