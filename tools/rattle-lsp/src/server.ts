import { fileURLToPath, pathToFileURL } from "node:url";
import * as path from "node:path";
import {
  Connection,
  Diagnostic,
  DidChangeConfigurationNotification,
  InitializeParams,
  InitializeResult,
  TextDocuments,
  TextDocumentSyncKind,
} from "vscode-languageserver";
import { TextDocument } from "vscode-languageserver-textdocument";
import { CliRattleCompiler, RattleCompiler } from "./compiler.js";
import { collectDiagnosticsByUri } from "./diagnostics.js";
import {
  DEFAULT_SETTINGS,
  RattleLspSettings,
  resolveSettings,
} from "./config.js";

export interface ServerDeps {
  /** Build a compiler from resolved settings. Overridden in tests. */
  compilerFactory?: (settings: RattleLspSettings, cwd: string) => RattleCompiler;
}

export function createServer(connection: Connection, deps: ServerDeps = {}): void {
  const documents = new TextDocuments(TextDocument);
  const compilerFactory =
    deps.compilerFactory ??
    ((settings, cwd) =>
      new CliRattleCompiler({
        command: settings.command,
        cwd,
        timeoutMs: settings.timeoutMs,
        maxBufferBytes: settings.maxBufferBytes,
      }));

  let settings: RattleLspSettings = DEFAULT_SETTINGS;
  let workspaceRoot: string | null = null;
  let supportsConfiguration = false;

  // URIs we last published diagnostics for, so a clean build clears stale ones.
  let published = new Set<string>();

  connection.onInitialize((params: InitializeParams): InitializeResult => {
    supportsConfiguration = Boolean(
      params.capabilities.workspace?.configuration
    );
    workspaceRoot = workspaceRootFrom(params);
    settings = resolveSettings(params.initializationOptions);
    return {
      capabilities: {
        textDocumentSync: {
          openClose: true,
          change: TextDocumentSyncKind.Incremental,
          save: true,
        },
      },
    };
  });

  connection.onInitialized(() => {
    if (supportsConfiguration) {
      void connection.client.register(
        DidChangeConfigurationNotification.type,
        undefined
      );
      void refreshSettings();
    }
  });

  connection.onDidChangeConfiguration(() => {
    void refreshSettings();
  });

  async function refreshSettings(): Promise<void> {
    if (!supportsConfiguration) return;
    const raw = await connection.workspace.getConfiguration("rattle.lsp");
    settings = resolveSettings(raw);
  }

  async function check(document: TextDocument): Promise<void> {
    const filePath = fileURLToPath(document.uri);
    const cwd = settings.cwd ?? workspaceRoot ?? path.dirname(filePath);
    const compiler = compilerFactory(settings, cwd);

    const result = await compiler.check({ filePath });

    if (result.code === null && result.stderr.trim() === "") {
      connection.window.showErrorMessage(
        `rattle-lsp: could not run compiler (${settings.command[0]}). ` +
          `Set "rattle.lsp.command" to your project's build command.`
      );
      return;
    }

    const byUri = collectDiagnosticsByUri(result.stderr, cwd);
    const { toSend, nextPublished } = planPublish(
      byUri,
      published,
      document.uri
    );
    for (const [uri, diagnostics] of toSend) {
      connection.sendDiagnostics({ uri, diagnostics });
    }
    published = nextPublished;
  }

  documents.onDidOpen((e) => {
    if (settings.trigger === "onOpen") void check(e.document);
  });
  documents.onDidSave((e) => {
    if (settings.trigger === "onSave") void check(e.document);
  });

  documents.listen(connection);
  connection.listen();
}

function workspaceRootFrom(params: InitializeParams): string | null {
  const folder = params.workspaceFolders?.[0]?.uri;
  if (folder) return fileURLToPath(folder);
  if (params.rootUri) return fileURLToPath(params.rootUri);
  return null;
}

/** Re-exported so `pathToFileURL` round-trips are easy to assert in tests. */
export function toFileUri(absPath: string): string {
  return pathToFileURL(absPath).toString();
}

/**
 * Decide what to publish for one check. Always emits the triggering document
 * (so its own errors clear when fixed), and emits an empty list for any URI we
 * reported last time that has no diagnostics now — otherwise fixed errors in
 * other files would linger in the editor. `nextPublished` tracks only URIs
 * that currently carry diagnostics, which becomes the stale set next time.
 */
export function planPublish(
  byUri: Map<string, Diagnostic[]>,
  previouslyPublished: Set<string>,
  triggeringUri: string
): { toSend: Map<string, Diagnostic[]>; nextPublished: Set<string> } {
  const toSend = new Map<string, Diagnostic[]>(byUri);
  if (!toSend.has(triggeringUri)) toSend.set(triggeringUri, []);
  for (const stale of previouslyPublished) {
    if (!toSend.has(stale)) toSend.set(stale, []);
  }
  const nextPublished = new Set<string>();
  for (const [uri, diagnostics] of byUri) {
    if (diagnostics.length > 0) nextPublished.add(uri);
  }
  return { toSend, nextPublished };
}

export type { Diagnostic };
