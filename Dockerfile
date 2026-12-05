# syntax=docker/dockerfile:1
#
# GrappleMap wasm editor build (the only C++ left; the site itself is built with npm, see web/).
# The build context is exactly the editor's inputs (.dockerignore is an allowlist), and
# scripts/editor-key.sh hashes the same set to version the result. Targets:
#
#   editor    FROM scratch, for `--output type=local,dest=<dir>`:
#               editor/                   the editor page (index.html, editor.{css,js},
#                                         libgrapplemap.{js,wasm,data}), served at /grapplemap/editor/
#               tojson/grapplemap.json    grapplemap-tojson output (JSON v1), the fixture for the
#                                         TypeScript parity tests (web/packages/data/test/parity.test.ts)
#             Depends on `test`, so it is only produced if the round-trip test passes.
#   test      round-trip test (tests/roundtrip.sh) against the native tools
#   builder   native + the emscripten web library (CMake preset `emscripten`)
#   native    native tools (CMake preset `native`: indexer, tojson, resave) and GrappleMap.txt.index

ARG EMSDK_VERSION=3.1.74

FROM --platform=linux/amd64 emscripten/emsdk:${EMSDK_VERSION} AS deps
RUN apt-get update && apt-get install -y --no-install-recommends \
      g++ libboost-dev libboost-program-options-dev libglm-dev \
    && rm -rf /var/lib/apt/lists/*
# Ubuntu 22.04 ships CMake 3.22; the presets need >= 3.24.
RUN pip3 install --no-cache-dir cmake==3.31.6 ninja==1.11.1.4
# glm for emcc from an isolated copy of the distro headers: putting /usr/include itself on
# emcc's include path would pull in the host's libc and boost headers.
RUN mkdir -p /opt/em-inc && cp -r /usr/include/glm /opt/em-inc/
ENV GLM_INCLUDE_DIR=/opt/em-inc

FROM deps AS native
ARG JOBS=4
WORKDIR /gm
COPY GrappleMap.txt CMakeLists.txt CMakePresets.json ./
COPY src ./src
# Builds the tools and runs the indexer (GrappleMap.txt.index, which the web library preloads).
RUN cmake --preset native && cmake --build --preset native -j${JOBS}

FROM native AS test
COPY tests ./tests
RUN GM_JSON_OUT=/gm/out/tojson/grapplemap.json tests/roundtrip.sh

FROM native AS builder
ARG JOBS=4
RUN cmake --preset emscripten && cmake --build --preset emscripten -j${JOBS}

FROM builder AS assemble
RUN mkdir -p /bundle/editor \
    && cp src/editor.html /bundle/editor/index.html \
    && cp src/editor.css src/editor.js build/emscripten/libgrapplemap.js \
          build/emscripten/libgrapplemap.wasm build/emscripten/libgrapplemap.data /bundle/editor/
COPY --from=test /gm/out/tojson /bundle/tojson

FROM scratch AS editor
COPY --from=assemble /bundle /
