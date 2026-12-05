// Copy grapplemap.json into public/ for the dev server, the build and the e2e tests.
// Source: $GM_JSON, default <repo>/out/grapplemap.json (the Docker `site` build output).
// In the Cloudflare layout the site's own copy is served at /grapplemap/grapplemap.json.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = process.env.GM_JSON ?? fileURLToPath(new URL("../../out/grapplemap.json", import.meta.url));
const dest = fileURLToPath(new URL("public/grapplemap.json", import.meta.url));

if (!existsSync(src)) {
  console.error(`grapplemap.json not found at ${src}; set GM_JSON or build the Docker site target into out/`);
  process.exit(1);
}
mkdirSync(fileURLToPath(new URL("public/", import.meta.url)), { recursive: true });
copyFileSync(src, dest);
console.log(`copied ${src} -> ${dest}`);
