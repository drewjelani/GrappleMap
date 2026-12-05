#!/bin/bash
# Tools and libraries for building GrappleMap's native tools (indexer, tojson, resave) on Ubuntu.
# The editor's web library additionally needs emscripten (emsdk 3.1.x) and an isolated glm
# include dir (libglm-dev); see doc/dev.md and the Dockerfile, which installs the same set.
# CMake must be >= 3.24 (Ubuntu 22.04's is older: `pip install cmake ninja`).
apt-get install --no-install-recommends -yqq \
  g++ \
  cmake \
  ninja-build \
  libboost-dev \
  libboost-program-options-dev \
  libglm-dev
