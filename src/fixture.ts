/**
 * An ordinary React 19 spike — the shape `@cloudflare/worker-bundler` is built
 * to bundle and typecheck. `@types/*` are devDependencies, so they are
 * installed with `dev: true` for the language service and never bundled.
 */

const PACKAGE_JSON = `${JSON.stringify(
  {
    name: "spike",
    private: true,
    type: "module",
    dependencies: { react: "^19", "react-dom": "^19" },
    devDependencies: { "@types/react": "^19", "@types/react-dom": "^19" },
  },
  null,
  2,
)}\n`;

const TSCONFIG = `${JSON.stringify(
  {
    compilerOptions: {
      target: "esnext",
      lib: ["esnext", "dom", "dom.iterable"],
      module: "preserve",
      moduleResolution: "bundler",
      jsx: "react-jsx",
      allowImportingTsExtensions: true,
      strict: true,
      skipLibCheck: true,
      noEmit: true,
    },
  },
  null,
  2,
)}\n`;

const CLIENT = `import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(<App />);
`;

/** Idiomatic React. Correct code — a correctly typed project reports nothing. */
const APP_OK = `import { useRef } from "react";

export function App() {
  const ref = useRef<HTMLDivElement>(null);
  return <div ref={ref}>spike</div>;
}
`;

/** `maxLength` takes a number. A real type error the checker must still catch. */
const APP_TYPE_ERROR = `import { useRef } from "react";

export function App() {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref}>
      <input maxLength="ten" />
    </div>
  );
}
`;

export type FixtureName = "ok" | "type-error";

export const FIXTURES: Record<FixtureName, Readonly<Record<string, string>>> = {
  ok: {
    "package.json": PACKAGE_JSON,
    "tsconfig.json": TSCONFIG,
    "src/client.tsx": CLIENT,
    "src/App.tsx": APP_OK,
  },
  "type-error": {
    "package.json": PACKAGE_JSON,
    "tsconfig.json": TSCONFIG,
    "src/client.tsx": CLIENT,
    "src/App.tsx": APP_TYPE_ERROR,
  },
};

/** The files the language service is asked about. */
export const CHECKED_FILES = ["src/App.tsx", "src/client.tsx"] as const;
