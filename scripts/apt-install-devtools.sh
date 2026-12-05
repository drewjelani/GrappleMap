#!/bin/bash
# Tools and libraries for building GrappleMap's native tools on Ubuntu (the Dockerfile
# installs the same set). The web library additionally needs emscripten (emsdk 3.1.x)
# and an isolated glm include dir; see src/SConstruct and the Dockerfile.
apt-get install --no-install-recommends -yqq \
  g++ \
  scons \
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
