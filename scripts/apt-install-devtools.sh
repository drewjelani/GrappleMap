#!/bin/bash
# Tools and libraries for building GrappleMap's native tools on Ubuntu (the Dockerfile
# installs the same set). The web library additionally needs emscripten (emsdk 3.1.x)
# and an isolated glm include dir; see CMakeLists.txt and the Dockerfile.
# CMake must be >= 3.24 (Ubuntu 22.04's is older: `pip install cmake ninja`).
apt-get install --no-install-recommends -yqq \
  g++ \
  cmake \
  ninja-build \
  pkg-config \
  libgraphviz-dev \
  libfreetype-dev \
  libftgl-dev \
  libboost-dev \
  libboost-program-options-dev \
  libboost-filesystem-dev \
  libboost-system-dev \
  libosmesa6-dev \
  libglu1-mesa-dev \
  libpng-dev \
  libglm-dev
