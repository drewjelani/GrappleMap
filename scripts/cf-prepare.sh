#!/bin/bash
# Lay out the static site for the Cloudflare Worker (cloudflare/dist/, served at /grapplemap/):
#
#   scripts/cf-prepare.sh <editor_dir> [app_dist]
#
# <editor_dir> is the editor bundle's editor/ directory (index.html, editor.{css,js},
#   libgrapplemap.{js,wasm,data}): the `editor-<key>.tar.gz` asset of the `editor-builds`
#   release for this checkout's scripts/editor-key.sh, or a local
#   `docker build --target editor --output type=local,dest=out/editor-bundle .`
# [app_dist] is the built React app, including the v2 export in data/v2/ (default web/app/dist:
#   `cd web && npm ci && npm run build`).
#
# Result (see cloudflare/wrangler.toml):
#   dist/grapplemap/                the app (index.html, assets/) and data/v2/
#   dist/grapplemap/editor/         the wasm editor
#   dist/grapplemap/REVISION        the git commit the site was built from
#   dist/_redirects, dist/_headers  app route rewrites + legacy redirects; caching
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
abs() { (cd "$1" 2>/dev/null && pwd) || echo "$1"; }
editor=$(abs "${1:?usage: $0 <editor_dir> [app_dist]}")
app=$(abs "${2:-$root/web/app/dist}")
cd "$root"
[ -f "$editor/index.html" ] && [ -f "$editor/libgrapplemap.wasm" ] ||
	{ echo "$editor: not an editor bundle (index.html, libgrapplemap.wasm)" >&2; exit 1; }
[ -f "$app/index.html" ] || { echo "$app/index.html not found (build it: cd web && npm run build)" >&2; exit 1; }
[ -f "$app/data/v2/index.json" ] || { echo "$app/data/v2/index.json not found" >&2; exit 1; }

out=cloudflare/dist/grapplemap
rm -rf cloudflare/dist
mkdir -p "$out"

cp -R "$app"/. "$out/"
mkdir "$out/editor"
cp -R "$editor"/. "$out/editor/"
git rev-parse HEAD > "$out/REVISION"

cp cloudflare/_redirects cloudflare/_headers cloudflare/dist/

echo "cloudflare/dist: $(find cloudflare/dist -type f | wc -l | tr -d ' ') files, $(du -sh cloudflare/dist | cut -f1)"
