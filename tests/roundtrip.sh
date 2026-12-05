#!/bin/bash
# Round-trip test (modernization plan 2.1). Run from anywhere after building the tools
# (cmake --preset native && cmake --build --preset native --target tools); the Dockerfile's
# `test` target runs it. GM_BIN overrides the tool directory (default: build/native).
#
#   1. load(GrappleMap.txt) -> save must be byte-identical to the input.
#   2. grapplemap-tojson output must agree with an independent decoder of the text format
#      (tests/check_json.py): counts, names, line numbers, every pose, reorientations.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
db=${1:-$root/GrappleMap.txt}
bin=${GM_BIN:-$root/build/native}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# Work on a copy: loading writes <db>.index next to the database.
cp "$db" "$tmp/db.txt"

echo "== load -> save"
"$bin/grapplemap-resave" "$tmp/db.txt" "$tmp/resaved.txt"
if cmp "$tmp/db.txt" "$tmp/resaved.txt"; then
	echo "OK: resaved database is byte-identical ($(wc -c < "$tmp/db.txt") bytes)"
else
	diff "$tmp/db.txt" "$tmp/resaved.txt" | head -40
	echo "FAIL: resaved database differs"
	exit 1
fi

echo "== tojson"
"$bin/grapplemap-tojson" --db "$tmp/db.txt" --output "$tmp/gm.json"
python3 "$root/tests/check_json.py" "$tmp/db.txt" "$tmp/gm.json"
