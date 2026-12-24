# Running the Rattle compiler behind rattle-lsp (Linux x86-64)

The LSP does not analyze code itself — it runs the real Rattle compiler and
parses its diagnostics. This directory builds that compiler in a container so
the LSP has something to call.

## Hard requirements (from rattle/README.md)

- **x86-64 Linux.** The backend emits x86-64 and the verification models Linux.
  On Apple Silicon these commands use `--platform=linux/amd64` (emulation) and
  will be **much** slower — prefer a native x86-64 host or CI.
- **~100 GB free disk** and **32 GiB RAM** for the build.
- A full bootstrap takes **4–6 hours** on 12 cores natively.

> If you don't have all three, build on CI or a Linux box, not a laptop.

## 1. Build the toolchain image

```sh
# from the repo root
docker build --platform=linux/amd64 \
  -t rattle-build \
  -f tools/rattle-lsp/docker/Dockerfile \
  tools/rattle-lsp/docker
```

This installs Bazel 9.3.1 (via bazelisk, honoring `.bazelversion`), the pinned
Rust nightly + musl target, and the GNU build tools. It contains **no** compiled
Rattle yet.

## 2. Build the compiler once (the slow step)

```sh
# from the repo root; mounts your checkout so build/rattle lands on the host
docker run --rm --platform=linux/amd64 \
  -v "$PWD":/src -w /src/rattle \
  rattle-build \
  bash /src/tools/rattle-lsp/docker/build-rattle.sh
```

When it finishes you'll have `rattle/build/rattle` and
`rattle/bazel-bin/library/*/*.rti` in your checkout.

## 3. Point the LSP at it

In your editor's settings (`rattle.lsp`):

```jsonc
{
  "rattle.lsp.command": [
    "docker", "run", "--rm", "--platform=linux/amd64",
    "-v", "${workspaceFolder}:/src", "-w", "/src/rattle",
    "rattle-build",
    "bash", "/src/tools/rattle-lsp/docker/rattle-check.sh", "{file}"
  ],
  "rattle.lsp.cwd": "${workspaceFolder}",
  "rattle.lsp.trigger": "onSave"
}
```

`rattle-check.sh` builds the `bank` example crate by default. For your own
crate, set these env vars in the command (via `-e`):

| Var | Default | Meaning |
|---|---|---|
| `CRATE_NAME` | `bank` | Crate being checked |
| `CRATE_SRC` | `tests/first_programs/bank/src/main.rt` | Crate root, repo-relative |
| `LIBRARY_CRATES` | `core,os,access,heap,global,alloc,std` | Library crates to link |

## What is and isn't verified

The Dockerfile and scripts are pinned to the repo's real toolchain versions and
the scripts are syntax-checked, but **this recipe has not been executed** — it
was authored on Apple Silicon with ~10 GB free disk, where the build cannot run.
Treat the first real build on adequate hardware as the verification step. If
the bootstrap needs a package this image lacks, add it to the Dockerfile's
`apt-get` line.
