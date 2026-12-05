Development
===========

The repo has two independent builds:

| What | Toolchain | Where | CI |
|---|---|---|---|
| The site: the React app, `@grapplemap/{data,player}`, export v2, `grapplemap.sqlite`, Cloudflare deploy | Node 24 + npm | `web/`, `cloudflare/`, `scripts/cf-prepare.sh` | `.github/workflows/ci.yml` |
| The wasm editor (`/grapplemap/editor/`) and the C++ round-trip test | CMake + emsdk (Docker) | `src/`, `CMakeLists.txt`, `Dockerfile`, `tests/` | `.github/workflows/editor.yml` |

The site needs no C++: everything it serves is made from `GrappleMap.txt` and `data/` by the
TypeScript export, except the editor, which it takes as a prebuilt bundle. See
[web/README.md](../web/README.md) for the npm side.

The editor bundle
-----------------

    docker build --target editor --output type=local,dest=out/editor-bundle .

builds the native tools, runs the round-trip test (`tests/roundtrip.sh`: load → save is
byte-identical, and `grapplemap-tojson` agrees with an independent decoder), then the emscripten
library, and writes:

    out/editor-bundle/editor/                   index.html, editor.{css,js}, libgrapplemap.{js,wasm,data}
    out/editor-bundle/tojson/grapplemap.json    grapplemap-tojson output (JSON v1): the fixture for the
                                                TypeScript parity tests (web/packages/data/test/parity.test.ts)

The Docker build context is an allowlist (`.dockerignore`): `GrappleMap.txt`, the CMake files,
`src/` and the round-trip test. `scripts/editor-key.sh` hashes exactly those plus the `Dockerfile`
and `.dockerignore` (git tree hashes of a commit, so uncommitted changes don't count) into the
**editor key**.

**How CI versions and consumes it.** `ci.yml` calls `editor.yml` on every run. That looks for
the asset `editor-<key>.tar.gz` on the prerelease
[`editor-builds`](https://github.com/drewjelani/GrappleMap/releases/tag/editor-builds) and only
builds when it's missing, i.e. when the editor's inputs changed (`src/**`, `GrappleMap.txt`,
which the editor preloads together with its `.index`, `CMake*`, the `Dockerfile`, the round-trip
test), or on the very first run. Pushes publish the new asset (pull requests don't; they pass the
bundle on as a run artifact). Assets are never replaced. The site job then uses the bundle for its
own checkout's key, so web-only changes never rebuild the editor and every deploy is pinned to the
editor built from the same sources. To rebuild and re-test an existing key, run `editor` by hand
(Actions → editor → Run workflow); it doesn't touch the published asset. To force new builds of
every key, bump the salt in `scripts/editor-key.sh`.

To use a published bundle locally instead of building it:

    key=$(scripts/editor-key.sh)
    gh release download editor-builds -p "editor-$key.tar.gz" -D out
    mkdir -p out/editor-bundle && tar -xzf "out/editor-$key.tar.gz" -C out/editor-bundle

Building the C++ without Docker
-------------------------------

The build is CMake (>= 3.24) with two presets. The native tools need only a C++17 compiler and
Boost (headers + `program_options`; `scripts/apt-install-devtools.sh` on Ubuntu):

    cmake --preset native
    cmake --build --preset native -j8

This builds into `build/native/`:

- `grapplemap-indexer`: writes `GrappleMap.txt.index` next to the database (run by the build;
  the editor preloads it)
- `grapplemap-tojson`: the JSON v1 export ([json-format.md](json-format.md) describes v2 and what
  changed from v1), used by the round-trip and parity tests
- `grapplemap-resave`: load → save, used by the round-trip test (`tests/roundtrip.sh`)

The emscripten library `libgrapplemap.{js,wasm,data}` preloads `GrappleMap.txt` and its index, so
build it second, into `build/emscripten/`. It needs emsdk 3.1.x (`EMSDK` set, e.g. by
`emsdk_env.sh`) and glm headers in an isolated include dir:

    mkdir -p /opt/em-inc && cp -r /usr/include/glm /opt/em-inc/
    GLM_INCLUDE_DIR=/opt/em-inc cmake --preset emscripten
    cmake --build --preset emscripten -j8

Both presets build with `-Wall -Wextra -pedantic` and no warnings, except four C++17
deprecation warnings in the emscripten build for `std::wstring_convert`/`std::codecvt_utf8`
(`editor_canvas.cpp`, `js_conversions.cpp`), which have no drop-in standard replacement.

Both presets write `compile_commands.json` into their build dir for clangd and other tooling
(e.g. `ln -s build/native/compile_commands.json .`).

What was removed
----------------

Upstream's legacy pages (search, composer, explorer, example drills: `gm.js`, `graphdisplay.*`,
the vendored Babylon/d3/sorttable), the offline media pipeline (`mkpospages`, `images.*`,
`makevideo`/`mkvid`, the drill scripts and the Blender importer) and the tools nothing used
(`todot`, `dbtojs`, `diff`) are gone, along with the Caddy and pospages images. The React app
replaces the pages, with live rendering instead of pre-rendered media. They are in the git history
before this change (and upstream, Eelis/GrappleMap).
