import { describe, it, expect } from "vitest";
import { CliRattleCompiler } from "../src/compiler.js";

const nodeBin = process.execPath;

function compiler(script: string) {
  return new CliRattleCompiler({
    command: [nodeBin, "-e", script, "--", "{file}"],
    cwd: process.cwd(),
    timeoutMs: 10_000,
    maxBufferBytes: 1024 * 1024,
  });
}

describe("CliRattleCompiler", () => {
  it("substitutes {file} and captures stderr + a non-zero exit code", async () => {
    const script =
      "const f = process.argv[process.argv.length - 1];" +
      "process.stderr.write(`error: boom\\n  --> ${f}:1:1\\n`);" +
      "process.exit(1);";
    const res = await compiler(script).check({ filePath: "/abs/path/main.rt" });

    expect(res.code).toBe(1);
    expect(res.stderr).toContain("error: boom");
    expect(res.stderr).toContain("/abs/path/main.rt");
  });

  it("reports code 0 and stdout on a clean build", async () => {
    const res = await compiler("process.stdout.write('ok');").check({
      filePath: "/x.rt",
    });
    expect(res.code).toBe(0);
    expect(res.stdout).toBe("ok");
  });

  it("reports code null when the binary cannot be spawned", async () => {
    const broken = new CliRattleCompiler({
      command: ["definitely-not-a-real-binary-xyzzy"],
      cwd: process.cwd(),
      timeoutMs: 5_000,
      maxBufferBytes: 1024,
    });
    const res = await broken.check({ filePath: "/x.rt" });
    expect(res.code).toBeNull();
  });

  it("does not interpret shell metacharacters in the file path", async () => {
    // If this were run through a shell, the `; echo` would execute.
    const script =
      "const f = process.argv[process.argv.length - 1];" +
      "process.stdout.write(f);";
    const res = await compiler(script).check({
      filePath: "/tmp/a.rt; echo PWNED",
    });
    expect(res.stdout).toBe("/tmp/a.rt; echo PWNED");
    expect(res.stdout).not.toContain("PWNED\n");
  });
});
