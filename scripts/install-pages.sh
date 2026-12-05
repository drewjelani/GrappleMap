#!/bin/bash
# Build GrappleMap (unless SKIP_BUILD=1) and assemble the static web site.
#
#   scripts/install-pages.sh [output_dir]      (default: ./GrappleMap)
#
# Environment:
#   SKIP_BUILD=1   use the already-built build/emscripten/libgrapplemap.{js,wasm,data} and
#                  build/native/grapplemap-tojson
#   JOBS=n         build parallelism (default 4)
#   IMAGE_URL=...  where the search page loads thumbnails/videos from (default: res/, i.e. the
#                  mkpospages output served next to the site)
#
# The emscripten build needs EMSDK and GLM_INCLUDE_DIR (see CMakeLists.txt).

set -euo pipefail

cd "$(dirname "$0")/.."

output=${1:-./GrappleMap}

if [ -z "${SKIP_BUILD:-}" ]; then
	cmake --preset native && cmake --build --preset native -j"${JOBS:-4}"
	cmake --preset emscripten && cmake --build --preset emscripten -j"${JOBS:-4}"
fi

native=build/native
web=build/emscripten

echo "Creating $output/."

mkdir -p "$output"/{composer,explorer,editor}

cp vendor/babylon.js vendor/d3.v3.min.js vendor/sorttable.js "$output"/

cp src/gm.js src/search.js src/example-drills.html "$output"/
cp src/graphdisplay.{js,css} "$output"/
cp src/search.html "$output"/index.html
cp src/composer.html "$output"/composer/index.html
cp src/composer.js "$output"/composer/
cp src/explorer.html "$output"/explorer/index.html
cp src/explorer.js "$output"/explorer/
cp src/editor.html "$output"/editor/index.html
cp src/editor.{css,js} "$output"/editor/

# Each page loads libgrapplemap.js from its own directory, and emscripten resolves the
# .wasm/.data next to the script, so every page directory gets a copy.
for d in "$output" "$output"/composer "$output"/explorer "$output"/editor; do
	cp "$web"/libgrapplemap.{js,wasm,data} "$d"/
done

echo "image_url='${IMAGE_URL:-res/}';" > "$output"/config.js

cp GrappleMap.txt "$output"/
"$native"/grapplemap-tojson --db GrappleMap.txt --output "$output"/grapplemap.json

echo -e "\nFor the position pages with pictures/videos, run (with DejaVuSans.ttf in the cwd):\n"
echo -e "  build/native/grapplemap-mkpospages --output_dir=${output}\n"
