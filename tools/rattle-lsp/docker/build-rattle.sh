#!/usr/bin/env bash
# Build the Rattle compiler and standard library once, inside the toolchain
# container, with the repo root mounted at /src. Leaves build/rattle and
# bazel-bin/library/*/*.rti in your checkout for the LSP to use.
#
# Needs ~100 GB free disk and 32 GiB RAM; a full bootstrap takes 4-6 hours on
# 12 cores (much longer under x86 emulation on Apple Silicon).
set -euo pipefail

cd /src/rattle

echo ">>> Bootstrapping the compiler (this is the multi-hour step)..."
# antt already has the musl target from the image; bootstrap builds all stages.
./bootstrap.sh

echo ">>> Building standard library crates for --unproved checks..."
bazel build --output_groups=code \
  //library/{core,os,access,heap,global,alloc,std}

echo ">>> Done. build/rattle and bazel-bin/library/*/*.rti are ready."
