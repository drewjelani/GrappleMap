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

Then build the command-line tools (indexer, todot, dbtojs, tojson, resave, diff):

    cd src
    scons -j8 tools

`scons noX` also builds `grapplemap-mkpospages`, `grapplemap-mkvid` and the emscripten web
library `libgrapplemap.{js,wasm,data}`. The web library needs emsdk 3.1.x on the PATH and glm
headers in an isolated include dir:

    mkdir -p /opt/em-inc && cp -r /usr/include/glm /opt/em-inc/
    scons -j8 noX GLM_INCLUDE_DIR=/opt/em-inc

`scripts/install-pages.sh <dir>` assembles the static site, and `tests/roundtrip.sh` runs the
round-trip test against the built tools.

The JSON export (`grapplemap-tojson`) is documented in [json-format.md](json-format.md).
