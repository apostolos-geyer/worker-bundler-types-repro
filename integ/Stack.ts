/**
 * One Worker, no bindings. With `dev: true` in the test harness this runs
 * locally under workerd and never touches a Cloudflare account.
 */

import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Effect from "effect/Effect";

export const STAGE = "wbtypes";
export const WORKER_NAME = "wbtypes-repro";

/** Recent enough for `DecompressionStream` and the module-loader wasm import. */
export const COMPATIBILITY_DATE = "2026-07-01";

export const Repro = Cloudflare.Worker("Repro", {
  name: WORKER_NAME,
  main: new URL("../src/worker.ts", import.meta.url).href,
  url: true,
  compatibility: { date: COMPATIBILITY_DATE },
});

export default Alchemy.Stack(
  STAGE,
  {
    providers: Cloudflare.providers(),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const worker = yield* Repro;
    return { url: worker.url.as<string>() };
  }),
);
