import {
  Diagnostic,
  DiagnosticSeverity,
  Range,
} from "vscode-languageserver";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

/** One parsed diagnostic plus the source file the compiler attributed it to. */
export interface RattleDiagnostic {
  /** Path exactly as the compiler printed it after `-->` (may be relative). */
  file: string;
  diagnostic: Diagnostic;
}

const SEVERITY_RE = /^(error|warning)(?:\[([A-Za-z0-9]+)\])?:\s?(.*)$/;
const LOCATION_RE = /^\s*-->\s+(.+):(\d+):(\d+)\s*$/;

/**
 * Parse the Rattle compiler's rustc-style stderr into structured diagnostics.
 *
 * The format (see rattle/compiler/**\/tests/*.stderr) is:
 *
 *     error: <message>
 *       --> file.rt:LINE:COL
 *        |
 *     LL | <source line>
 *        |     ^^^^^^   <- caret run gives the span width
 *
 *     found N errors    <- summary, ignored
 *
 * Line/column from the `-->` line are 1-based (LSP wants 0-based). The caret
 * run width, when present, sets the range end on the same line; without it the
 * range is a single caret at the start position.
 */
export function parseRattleDiagnostics(stderr: string): RattleDiagnostic[] {
  const lines = stderr.split("\n");
  const out: RattleDiagnostic[] = [];

  for (let i = 0; i < lines.length; i++) {
    const header = SEVERITY_RE.exec(lines[i]);
    if (!header) continue;

    const [, sevWord, code, message] = header;
    const severity =
      sevWord === "warning"
        ? DiagnosticSeverity.Warning
        : DiagnosticSeverity.Error;

    // The location line is the next non-empty line; bail if it isn't there.
    const loc = LOCATION_RE.exec(lines[i + 1] ?? "");
    if (!loc) continue;

    const [, file, lineStr, colStr] = loc;
    const line = Number(lineStr) - 1;
    const col = Number(colStr) - 1;
    if (line < 0 || col < 0) continue;

    const width = caretWidth(lines, i + 2);
    const range: Range = {
      start: { line, character: col },
      end: { line, character: col + Math.max(width, 1) },
    };

    const diagnostic: Diagnostic = {
      range,
      severity,
      source: "rattle",
      message: message.trim(),
    };
    if (code) diagnostic.code = code;

    out.push({ file, diagnostic });
  }

  return out;
}

/**
 * Width of the caret run (`^^^^`) in the snippet that follows a location line.
 * Scans a few lines until the carets appear; stops at a blank line or the next
 * diagnostic header so we never swallow an unrelated span. Returns 0 if none.
 */
function caretWidth(lines: string[], from: number): number {
  for (let i = from; i < lines.length && i < from + 6; i++) {
    const line = lines[i];
    if (line.trim() === "" || SEVERITY_RE.test(line)) break;
    const carets = /\^+/.exec(line);
    if (carets) return carets[0].length;
  }
  return 0;
}

/**
 * Parse `stderr` and key the diagnostics by `file://` URI, resolving the
 * compiler's (possibly relative) paths against the build `cwd`. This is the
 * exact shape the server publishes, so a test can assert it without a
 * connection.
 */
export function collectDiagnosticsByUri(
  stderr: string,
  cwd: string
): Map<string, Diagnostic[]> {
  const byUri = new Map<string, Diagnostic[]>();
  for (const { file, diagnostic } of parseRattleDiagnostics(stderr)) {
    const abs = path.isAbsolute(file) ? file : path.resolve(cwd, file);
    const uri = pathToFileURL(abs).toString();
    const list = byUri.get(uri);
    if (list) list.push(diagnostic);
    else byUri.set(uri, [diagnostic]);
  }
  return byUri;
}
