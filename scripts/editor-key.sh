#!/bin/bash
# Print the editor key: a hash of everything the wasm editor build (Dockerfile target `editor`)
# depends on, i.e. the Docker build context (.dockerignore allowlist) plus the Dockerfile. The
# editor workflow publishes the build as asset editor-<key>.tar.gz on the `editor-builds`
# release, and the site build downloads the asset for its checkout's key, so a web-only change
# never rebuilds the editor and every site deploy is pinned to the editor built from the same
# sources.
#
#   scripts/editor-key.sh [<commit>]       (default HEAD; uncommitted changes are not included)
#
# Changing GrappleMap.txt changes the key: the editor preloads it (and its .index).
set -euo pipefail
cd "$(dirname "$0")/.."
rev=${1:-HEAD}
# Bump to force a rebuild of every key (e.g. after a change to how the bundle is packed).
salt="editor-bundle v1"
{
	echo "$salt"
	git ls-tree -r "$rev" -- Dockerfile .dockerignore GrappleMap.txt CMakeLists.txt \
		CMakePresets.json src tests/roundtrip.sh tests/check_json.py
} | git hash-object --stdin | cut -c1-16
