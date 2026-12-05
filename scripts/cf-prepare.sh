#!/bin/bash
# Lay out the static site for the Cloudflare Worker: <site_dir> -> cloudflare/dist/grapplemap/.
#
#   scripts/cf-prepare.sh <site_dir>
#
# <site_dir> is the Docker `site` target output:
#   docker build --target site --output type=local,dest=out .
set -euo pipefail

cd "$(dirname "$0")/.."

site=${1:?usage: $0 <site_dir>}
[ -f "$site/index.html" ] || { echo "$site/index.html not found" >&2; exit 1; }

rm -rf cloudflare/dist
mkdir -p cloudflare/dist/grapplemap
cp -R "$site"/. cloudflare/dist/grapplemap/
# GrappleMap.txt.index is a build by-product, not part of the site.
rm -f cloudflare/dist/grapplemap/GrappleMap.txt.index
echo "cloudflare/dist/grapplemap: $(find cloudflare/dist -type f | wc -l | tr -d ' ') files, $(du -sh cloudflare/dist | cut -f1)"
