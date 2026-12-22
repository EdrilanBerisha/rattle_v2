import { execFile } from "node:child_process";

export interface CheckRequest {
  /** Absolute path of the saved file that triggered the check. */
  filePath: string;
}

export interface CheckResult {
  stdout: string;
  stderr: string;
  /** Process exit code, or null if it was killed by a signal. */
  code: number | null;
}

export interface RattleCompiler {
  check(req: CheckRequest): Promise<CheckResult>;
}

export interface CliCompilerOptions {
  /**
   * argv for the compiler. The literal token "{file}" in any element is
   * replaced with the triggering file's absolute path. Passed to execFile
   * without a shell, so paths are never interpolated into a command string.
   */
  command: string[];
  /** Working directory for the build (usually the crate/workspace root). */
  cwd: string;
  /** Hard cap so a hung build can't wedge the editor. */
  timeoutMs: number;
  /** Cap captured output; verified builds can be noisy. */
  maxBufferBytes: number;
}

/** Runs the real Rattle compiler as a child process. */
export class CliRattleCompiler implements RattleCompiler {
  constructor(private readonly options: CliCompilerOptions) {}

  check(req: CheckRequest): Promise<CheckResult> {
    const [cmd, ...rest] = this.options.command;
    const args = rest.map((a) => a.replaceAll("{file}", req.filePath));

    return new Promise((resolve) => {
      execFile(
        cmd,
        args,
        {
          cwd: this.options.cwd,
          timeout: this.options.timeoutMs,
          maxBuffer: this.options.maxBufferBytes,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          // A non-zero exit is the normal case (the file had errors); the
          // diagnostics live in stderr either way. A spawn failure (ENOENT)
          // sets error.code to a string, which we report as null so the
          // server can tell "compiler ran and found errors" from "no compiler".
          let code: number | null = 0;
          if (error) {
            const c = (error as { code?: unknown }).code;
            code = typeof c === "number" ? c : null;
          }
          resolve({ stdout, stderr, code });
        }
      );
    });
  }
}
