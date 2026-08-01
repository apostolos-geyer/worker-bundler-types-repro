# worker-bundler `@types/*` reproduction

A runnable reproduction for [cloudflare/agents#2008](https://github.com/cloudflare/agents/issues/2008):
`@cloudflare/worker-bundler@0.2.2` installs DefinitelyTyped packages one
directory too deep, reports success, and TypeScript then resolves nothing.

```
bun install
bun test ./integ/
```

That runs the Worker locally under **workerd** via [alchemy](https://alchemy.run)'s
test harness (`dev: true`), against the **real npm registry**. No Cloudflare
account, no deploy, no credentials. Takes about six seconds.

## What it shows

The same React 19 spike is put through `installDependencies` +
`createTypescriptLanguageService` twice, in one isolate, and the two results are
printed side by side.

**before** — the layout `installDependencies` produces today:

```
installed:              @types/react-dom@19.2.4, @types/react@19.2.18, csstype@3.2.3,
                        react-dom@19.2.8, react@19.2.8, scheduler@0.27.0
warnings:               []
@types/react landed at: node_modules/@types/react/react/LICENSE
                        node_modules/@types/react/react/README.md
                        node_modules/@types/react/react/canary.d.ts
                        node_modules/@types/react/react/compiler-runtime.d.ts
@types/react/package.json readable: false
TS7016 src/App.tsx:1     Could not find a declaration file for module 'react'.
TS7016 src/App.tsx:5     Could not find a declaration file for module 'react/jsx-runtime'.
TS7016 src/client.tsx:1  Could not find a declaration file for module 'react-dom/client'.
TS7016 src/client.tsx:4  Could not find a declaration file for module 'react/jsx-runtime'.
```

The install reports `@types/react@19.2.18` in `installed` and **no warnings**.
Nothing anywhere says the package is unusable. The only symptom is TS7016,
whose own text suggests the package ships no types and invites you to send a
pull request to DefinitelyTyped — which sends you entirely the wrong way.

**after** — the same install with the archive's root directory stripped:

```
@types/react landed at: node_modules/@types/react/LICENSE
                        node_modules/@types/react/README.md
                        node_modules/@types/react/canary.d.ts
                        node_modules/@types/react/compiler-runtime.d.ts
@types/react/package.json readable: true
(no diagnostics)
```

And a third check confirms the fix does not simply silence the checker: with
`<input maxLength="ten" />` in the source, `TS2322 Type 'string' is not
assignable to type 'number'` is still reported.

## Why it happens

Tarball extraction strips the archive's root directory only when it is
literally `package/`. That is a convention of `npm pack`, not a rule of the
registry — DefinitelyTyped roots its tarballs at the package's bare name:

```console
$ curl -sL "$(curl -s https://registry.npmjs.org/@types/react-dom \
    | python3 -c 'import json,sys;d=json.load(sys.stdin);v=d["dist-tags"]["latest"];print(d["versions"][v]["dist"]["tarball"])')" \
    -o rd.tgz && tar tzf rd.tgz | head -3
react-dom/
react-dom/LICENSE
react-dom/README.md
```

So the root is never stripped and every file is written one level too deep.

## About the "after" half

`stripArchiveRoots` in [`src/worker.ts`](src/worker.ts) re-lays-out an
**already-installed** tree. It is not the proposed fix, and it is not something
you should copy into your own code beyond a stopgap — the fix belongs in the
extractor. This function exists only so both halves can run against the
published `0.2.2` and be compared in one process.

A patch that fixes extraction properly, with regression tests, is on
[`apostolos-geyer/agents@fix/worker-bundler-tarball-root`](https://github.com/apostolos-geyer/agents/tree/fix/worker-bundler-tarball-root).
It is not open as a pull request because `cloudflare/agents` currently limits
opening pull requests to repository collaborators.

## Layout

| Path                   | What it is                                                     |
| ---------------------- | -------------------------------------------------------------- |
| `src/fixture.ts`       | An ordinary React 19 project: deps, tsconfig, two source files. |
| `src/worker.ts`        | Runs both phases inside workerd, returns JSON from `/report`.   |
| `integ/Stack.ts`       | The alchemy Worker resource.                                    |
| `integ/repro.test.ts`  | Drives it and asserts the before/after difference.              |
