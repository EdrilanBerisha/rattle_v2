import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  createConnection,
  StreamMessageReader,
  StreamMessageWriter,
} from "vscode-languageserver/node.js";
import { createProtocolConnection } from "vscode-languageserver-protocol/node";
import {
  DidOpenTextDocumentNotification,
  InitializedNotification,
  InitializeRequest,
  PublishDiagnosticsNotification,
  type PublishDiagnosticsParams,
} from "vscode-languageserver-protocol";
import { createServer } from "../src/server.js";
import type { RattleCompiler } from "../src/compiler.js";

/**
 * Drives the server through the real JSON-RPC machinery over a pair of piped
 * streams — no child process, no build step — so the connection + TextDocuments
 * glue is exercised end to end with a stubbed compiler.
 */
describe("server end-to-end over JSON-RPC", () => {
  const disposers: Array<() => void> = [];
  afterEach(() => {
    for (const d of disposers.splice(0)) d();
  });

  function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
    return Promise.race([
      p,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error("timed out waiting for diagnostics")), ms)
      ),
    ]);
  }

  it("publishes diagnostics for an opened document", async () => {
    const c2s = new PassThrough();
    const s2c = new PassThrough();

    const filePath = "/tmp/e2e/main.rt";
    const uri = pathToFileURL(filePath).toString();
    const stderr =
      `error: boom here\n  --> ${filePath}:2:5\n   |\n2 |   let x\n   |     ^^^\n`;
    const compiler: RattleCompiler = {
      check: async () => ({ stdout: "", stderr, code: 1 }),
    };

    const serverConn = createConnection(
      new StreamMessageReader(c2s),
      new StreamMessageWriter(s2c)
    );
    createServer(serverConn, { compilerFactory: () => compiler });

    const client = createProtocolConnection(
      new StreamMessageReader(s2c),
      new StreamMessageWriter(c2s)
    );
    client.listen();
    disposers.push(() => client.dispose());

    const published = new Promise<PublishDiagnosticsParams>((resolve) => {
      client.onNotification(PublishDiagnosticsNotification.type, resolve);
    });

    await client.sendRequest(InitializeRequest.type, {
      processId: process.pid,
      rootUri: null,
      workspaceFolders: null,
      capabilities: {},
      initializationOptions: { trigger: "onOpen", cwd: "/tmp/e2e" },
    });
    await client.sendNotification(InitializedNotification.type, {});
    await client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: {
        uri,
        languageId: "rattle",
        version: 1,
        text: "fn main() {\n  let x\n}\n",
      },
    });

    const params = await withTimeout(published, 4000);
    expect(params.uri).toBe(uri);
    expect(params.diagnostics).toHaveLength(1);
    expect(params.diagnostics[0].message).toBe("boom here");
    expect(params.diagnostics[0].range.start).toEqual({ line: 1, character: 4 });
    expect(params.diagnostics[0].range.end).toEqual({ line: 1, character: 7 });
  });
});
