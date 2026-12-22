# Bringing Rattle to the Editor: A Diagnostics-First Language Server

*An engineering write-up of `rattle-lsp`, a thin Language Server that puts the
Rattle compiler's diagnostics where developers actually work.*

---

## TL;DR

[Rattle](https://github.com/anthropics/rattle) is a Rust-like, dependently-typed
language that verifies programs end to end — from source down to the x86-64
bytes that run on a formal model of the processor and Linux. It is a remarkable
compiler with, as of today, **no editor integration**. Developers see errors
only by running a build.

`rattle-lsp` closes that gap the cheapest way that is still correct: it does
**not** re-implement a single line of Rattle's analysis. It runs the real
compiler, parses its diagnostics, and speaks the Language Server Protocol to
your editor. The entire server is a few hundred lines of TypeScript with a
single load-bearing component — a parser for the compiler's error format — and
a test suite that pins that parser to real compiler output.

This post explains the design, the one constraint that dictates all of it, how
it runs on a Mac even though Rattle is Linux-only, and — candidly — what is and
is not verified.

---

## The constraint that shapes everything

A dependent-type checker is not a thing you want to re-build. Lean 4's
language server is the product of years of work and lives *inside* the compiler.
Rattle's checker is self-hosted in Rattle and backed by the AnTT proof
assistant. Re-implementing even a fraction of it in an editor plugin would be
both enormous and perpetually wrong.

So the design rule is: **the compiler is the source of truth; the server is
plumbing.** Two facts about Rattle make this not just easiest but *correct*:

1. **Rattle verifies a whole crate, not a buffer.** There is no meaningful
   "type-check these 12 unsaved lines in isolation" — proofs and borrow
   checking span the crate. So the server checks on *save*, invoking the real
   build, rather than trying to analyze an in-memory buffer.

2. **Rattle targets x86-64 Linux only.** The backend emits x86-64, and the
   verification models Linux syscalls specifically. The compiler therefore runs
   in a Linux environment — on a developer's Mac, that means a container. The
   server is designed to spawn an arbitrary command, so "the compiler" can just
   as easily be `docker run …` as a local binary.

Everything below follows from those two facts.

---

## Architecture

The server is four small modules behind a stdio LSP connection:

```mermaid
flowchart LR
  subgraph Editor
    E["VS Code / Neovim / …"]
  end
  subgraph "rattle-lsp (Node, runs natively on macOS)"
    S["server.ts<br/>LSP wiring + publish logic"]
    C["compiler.ts<br/>spawn, no shell, timeout"]
    D["diagnostics.ts<br/>stderr → LSP Diagnostics"]
    CFG["config.ts<br/>validated settings"]
    S --> C
    S --> D
    S --> CFG
  end
  subgraph "Linux (container)"
    R["rattle build --unproved …"]
  end
  E -- "LSP over stdio" --> S
  C -- "spawn argv" --> R
  R -- "rustc-style stderr" --> D
  D -- "publishDiagnostics" --> E
```

A single check, end to end:

```mermaid
sequenceDiagram
  autonumber
  participant Ed as Editor
  participant Sv as rattle-lsp
  participant Co as rattle (Linux)
  Ed->>Sv: didSave(main.rt)
  Sv->>Co: spawn ["rattle","build","--unproved",…]
  Co-->>Sv: exit 1 + stderr (errors)
  Sv->>Sv: parse stderr → Diagnostic[]
  Sv->>Sv: planPublish (+ clear stale files)
  Sv-->>Ed: publishDiagnostics(main.rt, […])
```

Responsibilities are deliberately narrow:

| Module | Does | Does **not** |
|---|---|---|
| `diagnostics.ts` | Parse stderr; map paths → `file://` URIs | Know anything about editors or processes |
| `compiler.ts` | Spawn the build, capture output, enforce a timeout | Interpret the output |
| `config.ts` | Validate editor-supplied settings | Trust them |
| `server.ts` | LSP handshake, sync, publish/clear logic | Analyze code |

---

## The one component that matters: the parser

Rattle prints diagnostics in a rustc-style format:

```
error: `Wrap<()>` doesn't implement `TryFrom<i32>`
  --> open_types.rt:25:13
   |
25 |     let _ = Wrap::<()>::try_from(1);
   |             ^^^^^^^^^^^^^^^^^^^^^^^

found 3 errors
```

The parser turns each block into an LSP `Diagnostic`:

- The `error:` / `warning:` line gives severity, an optional `[Exxx]` code, and
  the message.
- The `-->` line gives `file:line:col` (1-based; LSP wants 0-based).
- The run of `^` carets gives the span width, which becomes the range end.
- `found N errors` and other chatter are ignored.

Two subtleties are easy to get wrong and are pinned by tests:

- **The gutter width varies** (`25 |` vs `104 |`). The parser reads the
  authoritative `-->` line, never the gutter, so a four-digit line number does
  not shift the column.
- **Diagnostics can target multiple files.** The parser keeps each diagnostic's
  file, and the server resolves those (possibly relative) paths against the
  build directory into `file://` URIs — so an error the compiler blames on a
  *different* file still lights up the right editor tab.

Because this is the only non-trivial logic, it carries the most test weight,
and the tests run against **snapshots copied verbatim from the Rattle
repository's own compiler test suite** — not hand-written approximations.

---

## Running on a Mac without "porting" Rattle

A common question: *can we make Rattle run natively on Apple Silicon?* The
honest answer is that "native" would have to be **formally modeled**, not merely
compiled — Rattle's guarantee reaches down to a model of the processor and OS.
Native verified Darwin/ARM64 output would require an ARM64 backend *and* a
formal ARM64 + macOS-syscall model. That is a research programme, not a port.

What works today is simpler: run the compiler in Linux, and let the editor
integration live on the Mac.

```mermaid
flowchart LR
  subgraph "macOS host"
    Ed["Editor + rattle-lsp (Node)"]
    FS["workspace files"]
  end
  subgraph "Linux container"
    RC["rattle build"]
  end
  Ed -- "spawn docker run" --> RC
  FS -- "bind mount :/src" --> RC
  RC -- "stderr diagnostics" --> Ed
```

The server runs natively (Node is cross-platform); only the compiler call
crosses into Linux. The workspace is bind-mounted, so the paths the compiler
prints map cleanly back to files the editor knows.

---

## What's verified — and what isn't

Honesty is part of the design. Here is the real state of assurance:

```mermaid
flowchart TB
  subgraph "Verified by the test suite (24 tests, CI-able)"
    A["Parser vs. real compiler snapshots"]
    B["Path → file:// URI resolution"]
    C["Settings validation at the trust boundary"]
    D["Stale-diagnostic clearing"]
    E["No-shell spawn / {file} substitution / timeout"]
    F["In-process JSON-RPC: initialize → didOpen → publishDiagnostics"]
    G["Shipped binary stdio handshake"]
  end
  subgraph "NOT yet verified"
    X["End-to-end against a real rattle binary"]
    Y["Real-world diagnostic variety beyond snapshots"]
  end
```

The gap is deliberate and disclosed: the project was built on macOS, where
Rattle does not compile, so the server has never driven a *real* `rattle`
process. The compiler boundary is injected behind an interface precisely so
that this last mile is a configuration-and-verification step for whoever has a
Linux build — not a rewrite.

---

## Enterprise considerations

Even as a prototype, the design respects the things that matter when a tool
spawns compilers on developer machines inside an organization:

- **No shell.** The compiler is launched via `execFile` with an argv array.
  Editor-supplied file paths are arguments, never interpolated into a command
  string — a path like `a.rt; rm -rf ~` is inert. This is covered by a test.
- **Settings are untrusted input.** Everything under `rattle.lsp.*` is validated
  field-by-field; a malformed `command`, a negative timeout, or a non-string
  array element falls back to a safe default rather than propagating.
- **Bounded blast radius.** Every build runs under a timeout and an output cap,
  so a hung or runaway verification can't wedge the editor or exhaust memory.
- **Deterministic, reviewable surface.** No telemetry, no network, no hidden
  state — the server reads files, spawns one configured command, and publishes
  diagnostics.
- **CI-friendly.** `npm test && npm run typecheck && npm run build` is the whole
  gate; the suite is hermetic (no real compiler needed) and runs in under a
  second.

---

## Limitations and roadmap

- **No hover, go-to-definition, or completion.** Diagnostics first; these need
  structured output from the compiler, not stderr scraping.
- **Save-triggered only.** Correct for a whole-crate verifier, but it means
  feedback latency equals build latency. A `--watch`/daemon mode in the compiler
  would change this.
- **Config is manual.** The server can't yet read a crate's build flags from a
  manifest; you supply the `command`. The natural next step is to learn the
  crate graph from the workspace.
- **Richer diagnostics.** `note:`/`help:` lines and multi-line spans are not yet
  modeled as related information.

Each of these is additive and sits behind the same compiler-is-truth boundary.
None requires understanding the proof theory — which is exactly the point.

---

## Closing

The lesson generalizes beyond Rattle: for a compiler with a stable textual
diagnostic format, you can deliver real editor value without touching the
analysis. Wrap the compiler, parse its truth, speak LSP, and be honest about the
seam you didn't cross. For a language whose whole premise is *verified
correctness*, a tool that is modest and truthful about its own guarantees is the
only kind worth shipping.

*Source: `tools/rattle-lsp/` on the `feat/rattle-lsp` branch. Apache-2.0.*
