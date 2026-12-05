// Write the v2 export into public/data/v2/ for the dev server, the build and the e2e tests:
// the same as `npm run export -- --out app/public/data/v2` (from web/). No C++ needed; it is made
// from <repo>/GrappleMap.txt and the committed ids (<repo>/data/). Served at /grapplemap/data/v2/.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/export.ts", import.meta.url));
const out = fileURLToPath(new URL("public/data/v2", import.meta.url));
execFileSync(process.execPath, [script, "--out", out], { stdio: "inherit" });
