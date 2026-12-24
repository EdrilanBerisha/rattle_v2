# syntax=docker/dockerfile:1
#
# Toolchain image for building the Rattle compiler on x86-64 Linux.
# This image does NOT contain a built compiler — it has the tools. You build
# the compiler once with docker/build-rattle.sh (see docker/README.md), which
# leaves build/rattle in your mounted checkout.
#
# Rattle is x86-64 Linux only. On Apple Silicon this image runs under emulation
# (`--platform=linux/amd64`), which is slow; prefer a native x86-64 host or CI.

FROM --platform=linux/amd64 ubuntu:24.04

# Pins taken from the repo: rattle/.bazelversion and antt/rust-toolchain.toml.
ARG BAZELISK_VERSION=1.22.1
ARG RUST_CHANNEL=nightly-2026-08-15
ARG RUST_MUSL_TARGET=x86_64-unknown-linux-musl

ENV DEBIAN_FRONTEND=noninteractive
# Ubuntu 24.04 ships bash >=5 and coreutils >=9, above the README's minimums.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git \
      build-essential musl-tools \
      coreutils bash \
    && rm -rf /var/lib/apt/lists/*

# Bazelisk honours rattle/.bazelversion (9.3.1) at build time.
RUN curl -fsSLo /usr/local/bin/bazel \
      "https://github.com/bazelbuild/bazelisk/releases/download/v${BAZELISK_VERSION}/bazelisk-linux-amd64" \
    && chmod +x /usr/local/bin/bazel

# rustup with the pinned nightly and the musl target antt builds against.
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo
ENV PATH=/opt/cargo/bin:${PATH}
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y \
      --no-modify-path \
      --default-toolchain "${RUST_CHANNEL}" \
      --profile minimal \
      --component clippy rustfmt \
    && rustup target add "${RUST_MUSL_TARGET}"

WORKDIR /src/rattle
CMD ["bash"]
