# syntax=docker/dockerfile:1
#
# GrappleMap build. Targets:
#
#   site      static web site only (FROM scratch), for `--output type=local,dest=<dir>`
#             (this is what gets deployed to Cloudflare)
#   web       Caddy serving the site on :80, plus mkpospages output from a /srv/pages volume
#             (the LAN mirror; ghcr.io/drewjelani/grapplemap)
#   pospages  native grapplemap-mkpospages + ffmpeg; writes position pages, thumbnails and
#             videos to /out (ghcr.io/drewjelani/grapplemap-pospages)
#   test      round-trip test (tests/roundtrip.sh); the build fails if the test fails
#   native    native tools (CMake preset `native`) and GrappleMap.txt.index
#   builder   native + the emscripten web library (CMake preset `emscripten`)

ARG EMSDK_VERSION=3.1.74

FROM --platform=linux/amd64 emscripten/emsdk:${EMSDK_VERSION} AS deps
RUN apt-get update && apt-get install -y --no-install-recommends \
      pkg-config g++ \
      libgraphviz-dev libfreetype-dev libftgl-dev \
      libboost-dev libboost-program-options-dev \
      libboost-filesystem-dev libboost-system-dev \
      libosmesa6-dev libglu1-mesa-dev libpng-dev libglm-dev \
    && rm -rf /var/lib/apt/lists/*
# Ubuntu 22.04 ships CMake 3.22; the presets need >= 3.24.
RUN pip3 install --no-cache-dir cmake==3.31.6 ninja==1.11.1.4
# glm for emcc from an isolated copy of the distro headers: putting /usr/include itself on
# emcc's include path would pull in the host's libc and boost headers.
RUN mkdir -p /opt/em-inc && cp -r /usr/include/glm /opt/em-inc/
ENV GLM_INCLUDE_DIR=/opt/em-inc

FROM deps AS native
ARG JOBS=6
WORKDIR /gm
COPY GrappleMap.txt CMakeLists.txt CMakePresets.json ./
COPY vendor ./vendor
COPY scripts ./scripts
COPY src ./src
# Builds the tools and runs the indexer (GrappleMap.txt.index, which the web library preloads).
RUN cmake --preset native && cmake --build --preset native -j${JOBS}

FROM native AS builder
ARG JOBS=6
RUN cmake --preset emscripten && cmake --build --preset emscripten -j${JOBS}

FROM native AS test
COPY tests ./tests
RUN tests/roundtrip.sh

FROM builder AS assemble
ARG GM_REVISION=unknown
RUN SKIP_BUILD=1 scripts/install-pages.sh /site && echo "${GM_REVISION}" > /site/REVISION

FROM scratch AS site
COPY --from=assemble /site /

# ── pospages job image: native mkpospages + ffmpeg (hours on the first run, incremental after)
FROM --platform=linux/amd64 ubuntu:22.04 AS pospages
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg fonts-dejavu-core libosmesa6 libglu1-mesa libftgl2 libpng16-16 \
      libboost-program-options1.74.0 libboost-filesystem1.74.0 libgvc6 libcgraph6 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /gm
COPY --from=native /gm/build/native/grapplemap-mkpospages /usr/local/bin/
COPY --from=native /gm/GrappleMap.txt /gm/GrappleMap.txt.index /gm/
# rendering.hpp loads "DejaVuSans.ttf" from the cwd
RUN cp /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf /gm/
ENTRYPOINT ["grapplemap-mkpospages", "--db", "/gm/GrappleMap.txt", "--output_dir", "/out"]

# ── LAN mirror runtime (keep last: the default target)
FROM caddy:2-alpine AS web
COPY --from=assemble /site /srv/site
COPY docker/Caddyfile /etc/caddy/Caddyfile
