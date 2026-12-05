#!/bin/bash
# Lay out the static site for the Cloudflare Worker (cloudflare/dist/, served at /grapplemap/):
#
#   scripts/cf-prepare.sh <site_dir> [app_dist]
#
# <site_dir> is the Docker `site` target output (legacy pages, wasm editor, grapplemap.json):
#   docker build --target site --output type=local,dest=out .
# [app_dist] is the built React app (default web/app/dist: `cd web && npm ci && npm run build`).
#
# Result (see cloudflare/wrangler.toml):
#   dist/grapplemap/                         the app (index.html, assets/)
#   dist/grapplemap/grapplemap.json, GrappleMap.txt, REVISION   data, from the site build
#   dist/grapplemap/editor/                  the wasm editor, unchanged (its permanent home)
#   dist/grapplemap/legacy/                  legacy search, composer, explorer, example drills
#   dist/_redirects, dist/_headers           app route rewrites + legacy redirects; asset caching
set -euo pipefail

cd "$(dirname "$0")/.."

site=${1:?usage: $0 <site_dir> [app_dist]}
app=${2:-web/app/dist}
[ -f "$site/index.html" ] || { echo "$site/index.html not found" >&2; exit 1; }
[ -f "$app/index.html" ] || { echo "$app/index.html not found (build it: cd web && npm run build)" >&2; exit 1; }

out=cloudflare/dist/grapplemap
rm -rf cloudflare/dist
mkdir -p "$out/legacy"

# Legacy pages: the site build minus what lives at the top level. They only use relative URLs
# (../gm.js etc.), so they work unchanged one level down.
cp -R "$site"/. "$out/legacy/"
rm -rf "$out/legacy/editor"
# GrappleMap.txt.index is a build by-product, not part of the site.
rm -f "$out/legacy/grapplemap.json" "$out/legacy/GrappleMap.txt" "$out/legacy/REVISION" \
	"$out/legacy/GrappleMap.txt.index"

# The app. Its own public/grapplemap.json copy is overwritten by the site build's export.
cp -R "$app"/. "$out/"
cp -R "$site/editor" "$out/editor"
for f in grapplemap.json GrappleMap.txt REVISION; do
	if [ -f "$site/$f" ]; then cp "$site/$f" "$out/$f"; fi
done

cp cloudflare/_redirects cloudflare/_headers cloudflare/dist/

echo "cloudflare/dist: $(find cloudflare/dist -type f | wc -l | tr -d ' ') files, $(du -sh cloudflare/dist | cut -f1)"
