# rattle-lsp

A small Language Server for [Rattle](../../README.md) that surfaces compiler
diagnostics in your editor. It does **not** re-implement any of Rattle's
analysis — it runs the real compiler and translates its output to LSP.

> **Status: prototype.** The diagnostic parser and LSP plumbing are unit- and
> integration-tested, but the server has **not** been exercised against a real
> `rattle` binary end to end, because Rattle only builds for x86-64 Linux and
> this was developed on macOS. Treat the compiler invocation as the part you
> must configure and verify for your setup.

## How it works

```
editor  ──LSP(stdio)──►  rattle-lsp  ──spawn──►  rattle build …  ──stderr──►  parsed → LSP diagnostics
```

On save (or open), the server runs your configured `rattle build` command,
parses the rustc-style diagnostics from stderr, and publishes them to the
editor. Because Rattle verifies a whole crate, there is no meaningful "check
this unsaved buffer" — checks run on the saved file.

## Running Rattle from macOS

Rattle targets **x86-64 Linux only**, so on a Mac the compiler runs in a Linux
container and the server talks to it. Point `rattle.lsp.command` at a wrapper:

```jsonc
{
  "rattle.lsp.command": [
    "docker", "run", "--rm",
    "-v", "${workspaceFolder}:/src", "-w", "/src",
    "my-rattle-image",
    "rattle", "build", "--unproved", "--crate-name", "app",
    "/* …your crate's library-crate flags… */"
  ],
  "rattle.lsp.cwd": "${workspaceFolder}",
  "rattle.lsp.trigger": "onSave"
}
```

The literal token `{file}` in the command is replaced with the saved file's
absolute path.

## Settings (`rattle.lsp`)

| Key | Default | Meaning |
|---|---|---|
| `command` | `["rattle","build","--unproved","{file}"]` | argv for the compiler (no shell). |
| `cwd` | workspace root | Build working directory. |
| `trigger` | `"onSave"` | `"onSave"` or `"onOpen"`. |
| `timeoutMs` | `120000` | Kill a hung build after this. |
| `maxBufferBytes` | `16777216` | Cap on captured output. |

The default `command` only type-checks a lone file and will not satisfy a real
crate graph; set it to your project's actual build command.

## Develop

```sh
npm install
npm test          # 24 tests: parser (real .stderr snapshots), compiler, config,
                  # publish logic, and an in-process JSON-RPC end-to-end test
npm run build     # emits out/
npm run typecheck
```

## License

Apache-2.0, matching the Rattle repository.
