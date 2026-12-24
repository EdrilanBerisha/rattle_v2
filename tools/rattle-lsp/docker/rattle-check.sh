#!/usr/bin/env bash
# The command rattle-lsp spawns on each save. Runs the already-built compiler
# on a crate and prints rustc-style diagnostics to stderr, which the LSP parses.
# Run inside the toolchain container with the repo mounted at /src.
#
# shortcut: builds one fixed crate graph (defaults to the `bank` example), not
#   the single {file} the editor passes; set CRATE_NAME / CRATE_SRC /
#   LIBRARY_CRATES for your project. Upgrade when the LSP learns to read a
#   workspace manifest and derive these itself.
set -euo pipefail

cd /src/rattle

: "${CRATE_NAME:=bank}"
: "${CRATE_SRC:=tests/first_programs/bank/src/main.rt}"
: "${LIBRARY_CRATES:=core,os,access,heap,global,alloc,std}"

# The editor passes the saved file as $1; currently informational (whole-crate
# verifier), kept so a future per-file mode is a drop-in.
saved_file="${1:-}"
: "${saved_file:=}"

if [ ! -x build/rattle ]; then
  echo "error: build/rattle not found — run docker/build-rattle.sh first" >&2
  exit 127
fi

libs=()
IFS=',' read -ra names <<< "$LIBRARY_CRATES"
for c in "${names[@]}"; do
  libs+=("$c=bazel-bin/library/$c/$c.rti")
done

exec build/rattle build --unproved \
  --crate-name "$CRATE_NAME" \
  --output "build/$CRATE_NAME" \
  --library-crates "$LIBRARY_CRATES" \
  "${libs[@]}" \
  "$CRATE_NAME=$CRATE_SRC,$LIBRARY_CRATES"
