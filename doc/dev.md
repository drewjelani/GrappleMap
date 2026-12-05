Development
===========

The easiest way to build everything is Docker (see the `Dockerfile` at the repo root):

    docker build --target site --output type=local,dest=out .   # static site in ./out
    docker build --target test .                                # round-trip test
    docker build --target web -t grapplemap .                   # Caddy image serving the site

Ubuntu
------

To install the tools and libraries for the native tools on Ubuntu, run:

    scripts/apt-install-devtools.sh

The build is CMake (>= 3.24) with two presets. Build the native tools (indexer, todot, dbtojs,
tojson, resave, diff, plus the offscreen renderers mkpospages and mkvid) into `build/native/`:

    cmake --preset native
    cmake --build --preset native -j8                 # or: --target tools (command-line tools only)

The native build also runs the indexer, which writes `GrappleMap.txt.index` next to the
database. The emscripten web library `libgrapplemap.{js,wasm,data}` preloads that index, so build
it second, into `build/emscripten/`. It needs emsdk 3.1.x (`EMSDK` set, e.g. by `emsdk_env.sh`)
and glm headers in an isolated include dir:

    mkdir -p /opt/em-inc && cp -r /usr/include/glm /opt/em-inc/
    GLM_INCLUDE_DIR=/opt/em-inc cmake --preset emscripten
    cmake --build --preset emscripten -j8

Both presets build with `-Wall -Wextra -pedantic` and no warnings, except four C++17
deprecation warnings in the emscripten build for `std::wstring_convert`/`std::codecvt_utf8`
(`editor_canvas.cpp`, `js_conversions.cpp`), which have no drop-in standard replacement.

Both presets write `compile_commands.json` into their build dir for clangd and other tooling
(e.g. `ln -s build/native/compile_commands.json .`).

`scripts/install-pages.sh <dir>` assembles the static site, and `tests/roundtrip.sh` runs the
round-trip test against the built tools.

The JSON export (`grapplemap-tojson`) is documented in [json-format.md](json-format.md).
