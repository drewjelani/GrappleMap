// Write the v2 export into public/data/v2/ for the dev server and the build (see app/copy-data.ts).
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../scripts/export.ts", import.meta.url));
const out = fileURLToPath(new URL("public/data/v2", import.meta.url));
execFileSync(process.execPath, [script, "--out", out], { stdio: "inherit" });
