/**
 * The bug and the fix, side by side, inside workerd against the real registry.
 *
 * `dev: true` runs the Worker locally rather than deploying it, so this needs
 * no Cloudflare account. Set `ALCHEMY_DEV=0` to force the deployed path.
 */

import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Test from "alchemy/Test/Bun";
import { expect } from "bun:test";
import * as Effect from "effect/Effect";
import * as HttpClientRequest from "effect/unstable/http/HttpClientRequest";
import type { PhaseReport } from "../src/worker.ts";
import Stack, { STAGE } from "./Stack.ts";

const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  providers: Cloudflare.providers(),
  state: Alchemy.localState(),
  stage: STAGE,
  dev: process.env.ALCHEMY_DEV !== "0",
});

const stack = beforeAll(deploy(Stack), { timeout: 600_000 });
afterAll(destroy(Stack), { timeout: 600_000 });

interface Report {
  fixture: string;
  before: PhaseReport;
  after: PhaseReport;
}

const report = (url: string, fixture: string) =>
  Effect.gen(function* () {
    const response = yield* Test.executeWhenReady(
      HttpClientRequest.get(`${url}/report?fixture=${fixture}`),
    );
    expect(response.status).toBe(200);
    return (yield* response.json) as unknown as Report;
  });

const show = (label: string, phase: PhaseReport) => {
  console.log(`  ${label}:`);
  console.log(`    installed:              ${phase.installed.join(", ")}`);
  console.log(`    warnings:               ${JSON.stringify(phase.warnings)}`);
  console.log(`    @types/react landed at: ${phase.typePaths.join("\n                            ")}`);
  console.log(
    `    @types/react/package.json readable: ${phase.typesReactPackageJson !== null}`,
  );
  for (const diagnostic of phase.diagnostics) {
    console.log(
      `    TS${diagnostic.code} ${diagnostic.file}:${diagnostic.line} ${diagnostic.message}`,
    );
  }
};

// --- 1. correct code ---------------------------------------------------------

test(
  "@types/react installs, resolves as nothing, and the only symptom is TS7016",
  Effect.gen(function* () {
    const { url } = yield* stack;
    const { before, after } = yield* report(url, "ok");

    console.log("fixture: idiomatic React, no errors in the source");
    show("before (as installed by 0.2.2)", before);
    show("after  (archive root stripped)", after);

    // The install itself looks completely healthy in both phases.
    expect(before.installed).toEqual(after.installed);
    expect(before.installed.some((e) => e.startsWith("@types/react@"))).toBe(
      true,
    );
    expect(before.warnings).toEqual([]);

    // ...but the package landed one directory too deep, so nothing resolves.
    expect(before.typesReactPackageJson).toBeNull();
    // Every file sits under an extra "react/" segment: the archive root.
    expect(
      before.typePaths.every((p) => p.startsWith("node_modules/@types/react/react/")),
    ).toBe(true);
    expect(before.diagnostics.some((d) => d.code === 7016)).toBe(true);

    // With the archive root stripped, the same install typechecks clean.
    expect(after.typesReactPackageJson).not.toBeNull();
    expect(
      after.typePaths.every((p) => p.startsWith("node_modules/@types/react/")),
    ).toBe(true);
    expect(after.diagnostics).toEqual([]);
  }),
  { timeout: 900_000 },
);

// --- 2. a real type error is still caught ------------------------------------

test(
  "stripping the root does not silence real errors — TS2322 still reported",
  Effect.gen(function* () {
    const { url } = yield* stack;
    const { after } = yield* report(url, "type-error");

    console.log("fixture: <input maxLength=\"ten\" />");
    show("after  (archive root stripped)", after);

    const mismatch = after.diagnostics.filter((d) => d.code === 2322);
    expect(mismatch.length).toBeGreaterThan(0);
    expect(mismatch[0]?.file).toContain("src/App.tsx");
    expect(mismatch[0]?.message).toContain("not assignable to type 'number'");
  }),
  { timeout: 900_000 },
);
