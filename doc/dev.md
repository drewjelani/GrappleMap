Ubuntu
======

To install the tools and libraries necessary for GrappleMap development on a Ubuntu machine, run:

    scripts/apt-install-devtools.sh

To build the command-line tools:

    cd src
    scons -j8 tools

`scons noX` also builds `grapplemap-mkpospages`, `grapplemap-mkvid` and the emscripten web
library `libgrapplemap.{js,wasm,data}` (needs emsdk 3.1.x and `GLM_INCLUDE_DIR`, see
`src/SConstruct`). `scripts/install-pages.sh <dir>` assembles the static site.
