/**
 * Runs the same React spike through `installDependencies` +
 * `createTypescriptLanguageService` twice, inside workerd, against the real npm
 * registry — once with the tarball layout `@cloudflare/worker-bundler@0.2.2`
 * produces, and once with the archive root stripped as it should have been.
 *
 * GET /report?fixture=ok|type-error → the side-by-side, as JSON.
 */

import {
  InMemoryFileSystem,
  installDependencies,
} from "@cloudflare/worker-bundler";
import type { FileSystem } from "@cloudflare/worker-bundler";
import { CHECKED_FILES, FIXTURES, type FixtureName } from "./fixture.ts";

/**
 * WHAT THIS IS, AND WHAT IT IS NOT.
 *
 * The bug is in tarball extraction: an npm tarball nests everything under ONE
 * root directory, and the installer strips it only when that directory is
 * literally `package/`. DefinitelyTyped's are not — `@types/react` roots at
 * `react/` — so every file lands one directory too deep and TypeScript resolves
 * nothing.
 *
 * The fix belongs in the extractor, which is what the upstream patch does. This
 * function is NOT that fix. It re-lays-out an ALREADY-INSTALLED tree so this
 * repro can show the fixed behaviour side by side while running the published
 * 0.2.2 for both halves. It exists only because the fix is not released yet.
 */
const stripArchiveRoots = (
  fileSystem: FileSystem,
  installed: readonly string[],
): void => {
  for (const entry of installed) {
    const at = entry.lastIndexOf("@");
    const name = at <= 0 ? entry : entry.slice(0, at);
    const root = `node_modules/${name}/`;

    // Already correct — the tarball rooted at `package/` and was stripped.
    if (fileSystem.read(`${root}package.json`) !== null) continue;

    const paths = fileSystem.list(root);
    const nested = paths.find(
      (path) =>
        path.endsWith("/package.json") &&
        path.slice(root.length).split("/").length === 2,
    );
    if (nested === undefined) continue;

    const prefix = nested.slice(0, nested.lastIndexOf("/") + 1);
    for (const path of paths) {
      if (!path.startsWith(prefix)) continue;
      const content = fileSystem.read(path);
      if (content !== null) {
        fileSystem.write(`${root}${path.slice(prefix.length)}`, content);
      }
      fileSystem.delete(path);
    }
  }
};

export interface Diagnostic {
  readonly file: string;
  readonly line: number;
  readonly code: number;
  readonly message: string;
}

export interface PhaseReport {
  readonly layout: "as-installed" | "root-stripped";
  /** `name@version` for everything fetched. Both phases install identically. */
  readonly installed: string[];
  /** Empty in BOTH phases — this is the part that makes the bug expensive. */
  readonly warnings: string[];
  /** Where `@types/react`'s files actually landed. */
  readonly typePaths: string[];
  /** `null` means TypeScript cannot see the package at all. */
  readonly typesReactPackageJson: string | null;
  readonly diagnostics: Diagnostic[];
  readonly ms: number;
}

interface LanguageService {
  getSemanticDiagnostics(fileName: string): unknown;
  getCompilerOptionsDiagnostics(): unknown;
}

interface RawDiagnostic {
  code: number;
  messageText: string | { messageText: string };
  start?: number;
  file?: { fileName: string; getLineAndCharacterOfPosition(pos: number): { line: number } };
}

const flatten = (
  messageText: RawDiagnostic["messageText"],
): string => (typeof messageText === "string" ? messageText : messageText.messageText);

const normalize = (raw: RawDiagnostic, fallbackFile: string): Diagnostic => ({
  file: raw.file?.fileName ?? fallbackFile,
  line:
    raw.file !== undefined && raw.start !== undefined
      ? raw.file.getLineAndCharacterOfPosition(raw.start).line + 1
      : 0,
  code: raw.code,
  message: flatten(raw.messageText),
});

const runPhase = async (
  fixture: FixtureName,
  layout: PhaseReport["layout"],
): Promise<PhaseReport> => {
  const started = Date.now();
  const fileSystem = new InMemoryFileSystem({ ...FIXTURES[fixture] });

  // `dev: true` — `@types/*` are devDependencies.
  const install = await installDependencies(fileSystem, { dev: true });

  if (layout === "root-stripped") {
    stripArchiveRoots(fileSystem, install.installed);
  }

  const { createTypescriptLanguageService } = await import(
    "@cloudflare/worker-bundler/typescript"
  );
  const { languageService } = (await createTypescriptLanguageService({
    fileSystem,
  })) as unknown as { languageService: LanguageService };

  const diagnostics: Diagnostic[] = [];
  for (const file of CHECKED_FILES) {
    const raw = (await languageService.getSemanticDiagnostics(
      file,
    )) as RawDiagnostic[];
    diagnostics.push(...raw.map((entry) => normalize(entry, file)));
  }

  return {
    layout,
    installed: [...install.installed].sort(),
    warnings: install.warnings,
    typePaths: fileSystem.list("node_modules/@types/react/").slice(0, 4),
    typesReactPackageJson: fileSystem.read(
      "node_modules/@types/react/package.json",
    ),
    diagnostics,
    ms: Date.now() - started,
  };
};

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/report") {
      return new Response("GET /report?fixture=ok|type-error\n", {
        status: 404,
      });
    }

    const fixture: FixtureName =
      url.searchParams.get("fixture") === "type-error" ? "type-error" : "ok";

    try {
      // Sequential, not parallel: each phase does its own registry fetches and
      // the timings are part of what this reports.
      const before = await runPhase(fixture, "as-installed");
      const after = await runPhase(fixture, "root-stripped");
      return Response.json({ fixture, before, after });
    } catch (error) {
      return Response.json(
        {
          fixture,
          error: error instanceof Error ? error.message : String(error),
        },
        { status: 500 },
      );
    }
  },
};
