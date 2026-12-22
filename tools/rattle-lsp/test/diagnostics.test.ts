import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { describe, it, expect } from "vitest";
import { DiagnosticSeverity } from "vscode-languageserver";
import {
  parseRattleDiagnostics,
  collectDiagnosticsByUri,
} from "../src/diagnostics.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) =>
  readFileSync(path.join(here, "fixtures", name), "utf8");

describe("parseRattleDiagnostics — real compiler snapshots", () => {
  it("parses open_types.stderr (3 errors) with exact first-error range", () => {
    const diags = parseRattleDiagnostics(fixture("open_types.stderr"));
    expect(diags).toHaveLength(3);

    const first = diags[0].diagnostic;
    expect(diags[0].file).toBe("open_types.rt");
    expect(first.severity).toBe(DiagnosticSeverity.Error);
    expect(first.source).toBe("rattle");
    expect(first.message).toBe("`Wrap<()>` doesn't implement `TryFrom<i32>`");
    // --> open_types.rt:25:13, 23 carets → 0-based [24:12, 24:35)
    expect(first.range).toEqual({
      start: { line: 24, character: 12 },
      end: { line: 24, character: 35 },
    });

    expect(diags[1].diagnostic.message).toBe("this needs a type annotation");
    expect(diags[2].diagnostic.message).toBe("this needs a type annotation");
  });

  it("parses all 17 errors in misdeclared.stderr including a 4-digit gutter line", () => {
    const diags = parseRattleDiagnostics(fixture("misdeclared.stderr"));
    expect(diags).toHaveLength(17);

    // The drop_for_copy error points at line 104 — the gutter there is wider
    // ("104 |"), which must not shift the parsed location since we read `-->`.
    const at104 = diags.find((d) => d.diagnostic.range.start.line === 103);
    expect(at104).toBeDefined();
    expect(at104!.diagnostic.range.start.character).toBe(0); // col 1 → 0
    expect(at104!.diagnostic.message).toContain("drop<T0>");
  });

  it("parses two_witnesses.stderr (2 errors)", () => {
    const diags = parseRattleDiagnostics(fixture("two_witnesses.stderr"));
    expect(diags).toHaveLength(2);
    expect(diags[0].diagnostic.message).toBe("`Holder<A>` doesn't implement `Near`");
  });
});

describe("parseRattleDiagnostics — edge cases", () => {
  it("reads warnings and the caret span width", () => {
    const diags = parseRattleDiagnostics(
      [
        "warning: unused variable `x`",
        "  --> foo.rt:3:9",
        "   |",
        "3 |     let x = 1;",
        "   |         ^",
        "",
      ].join("\n")
    );
    expect(diags).toHaveLength(1);
    expect(diags[0].diagnostic.severity).toBe(DiagnosticSeverity.Warning);
    expect(diags[0].diagnostic.range).toEqual({
      start: { line: 2, character: 8 },
      end: { line: 2, character: 9 },
    });
  });

  it("captures an optional error code like error[E291]", () => {
    const diags = parseRattleDiagnostics(
      "error[E291]: no interface for unseen text\n  --> a.rt:1:1\n"
    );
    expect(diags).toHaveLength(1);
    expect(diags[0].diagnostic.code).toBe("E291");
    expect(diags[0].diagnostic.message).toBe("no interface for unseen text");
  });

  it("gives a one-char range when there is no caret line", () => {
    const diags = parseRattleDiagnostics("error: boom\n  --> a.rt:2:5\n");
    expect(diags[0].diagnostic.range).toEqual({
      start: { line: 1, character: 4 },
      end: { line: 1, character: 5 },
    });
  });

  it("ignores an error header with no location line", () => {
    expect(parseRattleDiagnostics("error: dangling with no arrow\n")).toHaveLength(0);
  });

  it("ignores the trailing summary and blank input", () => {
    expect(parseRattleDiagnostics("found 3 errors\n")).toHaveLength(0);
    expect(parseRattleDiagnostics("")).toHaveLength(0);
  });
});

describe("collectDiagnosticsByUri", () => {
  it("resolves relative compiler paths against cwd into file URIs", () => {
    const byUri = collectDiagnosticsByUri(fixture("open_types.stderr"), "/work/crate");
    const expected = path.sep === "/" ? "file:///work/crate/open_types.rt" : undefined;
    if (expected) {
      expect([...byUri.keys()]).toEqual([expected]);
      expect(byUri.get(expected)).toHaveLength(3);
    } else {
      // Windows path separators differ; just assert the grouping shape.
      expect([...byUri.values()][0]).toHaveLength(3);
    }
  });

  it("keeps absolute compiler paths as-is", () => {
    const abs = path.resolve("/tmp/x.rt");
    const byUri = collectDiagnosticsByUri(`error: boom\n  --> ${abs}:1:1\n`, "/other");
    const uri = [...byUri.keys()][0];
    expect(uri.startsWith("file://")).toBe(true);
    expect(decodeURIComponent(uri)).toContain("x.rt");
  });
});
