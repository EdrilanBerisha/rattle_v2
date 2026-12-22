import { describe, it, expect } from "vitest";
import { Diagnostic } from "vscode-languageserver";
import { planPublish } from "../src/server.js";

const diag = (msg: string): Diagnostic => ({
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
  message: msg,
  source: "rattle",
});

const A = "file:///work/a.rt";
const B = "file:///work/b.rt";

describe("planPublish", () => {
  it("publishes the triggering file's errors and tracks it", () => {
    const { toSend, nextPublished } = planPublish(
      new Map([[A, [diag("boom")]]]),
      new Set(),
      A
    );
    expect(toSend.get(A)).toHaveLength(1);
    expect([...nextPublished]).toEqual([A]);
  });

  it("clears the triggering file when it becomes clean", () => {
    const { toSend, nextPublished } = planPublish(new Map(), new Set([A]), A);
    expect(toSend.get(A)).toEqual([]); // explicit clear
    expect(nextPublished.size).toBe(0);
  });

  it("clears a previously-reported other file that is now clean", () => {
    // Last run flagged B; this run (triggered by A) B is clean and A is clean.
    const { toSend, nextPublished } = planPublish(new Map(), new Set([B]), A);
    expect(toSend.get(A)).toEqual([]);
    expect(toSend.get(B)).toEqual([]);
    expect(nextPublished.size).toBe(0);
  });

  it("reports errors the compiler attributes to another file", () => {
    const { toSend, nextPublished } = planPublish(
      new Map([[B, [diag("in b")]]]),
      new Set(),
      A
    );
    expect(toSend.get(A)).toEqual([]); // trigger cleared
    expect(toSend.get(B)).toHaveLength(1);
    expect([...nextPublished]).toEqual([B]);
  });

  it("does not track empty entries as published", () => {
    const { nextPublished } = planPublish(
      new Map([[A, []]]),
      new Set(),
      A
    );
    expect(nextPublished.size).toBe(0);
  });
});
