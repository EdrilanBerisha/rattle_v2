import { describe, it, expect } from "vitest";
import { resolveSettings, DEFAULT_SETTINGS } from "../src/config.js";

describe("resolveSettings", () => {
  it("returns defaults for missing or non-object input", () => {
    expect(resolveSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(resolveSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(resolveSettings(42)).toEqual(DEFAULT_SETTINGS);
  });

  it("overrides valid fields and keeps defaults for the rest", () => {
    const s = resolveSettings({
      command: ["docker", "run", "rattle", "build", "{file}"],
      trigger: "onOpen",
      timeoutMs: 5000,
    });
    expect(s.command).toEqual(["docker", "run", "rattle", "build", "{file}"]);
    expect(s.trigger).toBe("onOpen");
    expect(s.timeoutMs).toBe(5000);
    expect(s.maxBufferBytes).toBe(DEFAULT_SETTINGS.maxBufferBytes);
  });

  it("rejects malformed fields instead of trusting them", () => {
    const s = resolveSettings({
      command: [],
      trigger: "whenever",
      timeoutMs: -1,
      cwd: "",
      maxBufferBytes: "big",
    });
    expect(s).toEqual(DEFAULT_SETTINGS);
  });

  it("rejects a command array containing non-strings", () => {
    const s = resolveSettings({ command: ["rattle", 7] });
    expect(s.command).toEqual(DEFAULT_SETTINGS.command);
  });
});
