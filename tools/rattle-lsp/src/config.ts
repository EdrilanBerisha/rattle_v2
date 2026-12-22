/**
 * User-facing settings, read from LSP `initializationOptions` or a
 * `workspace/configuration` response under the `rattle.lsp` section.
 */
export interface RattleLspSettings {
  /**
   * argv for the compiler; "{file}" is replaced with the saved file's path.
   *
   * shortcut: the default only type-checks a lone file and will not satisfy a
   * real crate graph; point this at your project's `rattle build ... ` (often
   * a `docker run`/`lima` wrapper) once you have one. Upgrade when the LSP
   * learns to read flags from a workspace manifest.
   */
  command: string[];
  /** Build working directory; null means "the workspace root". */
  cwd: string | null;
  /** When to run the compiler. A whole-crate verifier can't check an unsaved buffer. */
  trigger: "onSave" | "onOpen";
  timeoutMs: number;
  maxBufferBytes: number;
}

export const DEFAULT_SETTINGS: RattleLspSettings = {
  command: ["rattle", "build", "--unproved", "{file}"],
  cwd: null,
  trigger: "onSave",
  timeoutMs: 120_000,
  maxBufferBytes: 16 * 1024 * 1024,
};

/**
 * Merge raw editor-supplied settings over the defaults, ignoring anything of
 * the wrong shape. Settings cross a trust boundary, so every field is checked
 * rather than assumed.
 */
export function resolveSettings(raw: unknown): RattleLspSettings {
  const s = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== "object") return s;
  const r = raw as Record<string, unknown>;

  if (
    Array.isArray(r.command) &&
    r.command.length > 0 &&
    r.command.every((c) => typeof c === "string")
  ) {
    s.command = r.command as string[];
  }
  if (typeof r.cwd === "string" && r.cwd.length > 0) s.cwd = r.cwd;
  if (r.trigger === "onSave" || r.trigger === "onOpen") s.trigger = r.trigger;
  if (typeof r.timeoutMs === "number" && r.timeoutMs > 0)
    s.timeoutMs = r.timeoutMs;
  if (typeof r.maxBufferBytes === "number" && r.maxBufferBytes > 0)
    s.maxBufferBytes = r.maxBufferBytes;

  return s;
}
