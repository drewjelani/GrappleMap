// Write the v2 export into public/data/v2/ for the dev server, the build and the e2e tests:
// the same as `npm run export -- --out app/public/data/v2` (from web/). No C++ needed; it is made
// from <repo>/GrappleMap.txt and the committed ids (<repo>/data/). Served at /grapplemap/data/v2/.
//
// Then, for the app only, content-addressed copies of index.json and details.json
// (index.<hash>.json, details.<hash>.json; hash = the first 8 hex digits of the SHA-256 in
// manifest.json, see `hashedName`). The app loads and preloads those (vite.config.ts), so they can
// be cached forever (cloudflare/_headers); index.json and details.json stay, under their stable
// names, for everyone else.
import { execFileSync } from "node:child_process";
import { copyFileSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hashedName, type ManifestFiles } from "./hashed.ts";

const script = fileURLToPath(new URL("../scripts/export.ts", import.meta.url));
const out = fileURLToPath(new URL("public/data/v2", import.meta.url));
execFileSync(process.execPath, [script, "--out", out], { stdio: "inherit" });

// Old copies from earlier runs (the export only replaces its own files).
for (const f of readdirSync(out)) if (/^(index|details)\.[0-9a-f]{8}\.json$/.test(f)) rmSync(join(out, f));

const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as ManifestFiles;
for (const file of [manifest.index, manifest.details]) {
  if (!file) continue;
  const name = hashedName(file);
  copyFileSync(join(out, file.path), join(out, name));
  console.log(`  ${file.path} -> ${name}`);
}
