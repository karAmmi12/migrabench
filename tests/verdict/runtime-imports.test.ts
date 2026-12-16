// Imports à l'exécution des fichiers surveillés, lus sur l'arbre syntaxique
// de TypeScript (relecture Gemini de #329, point 3 ; spec 07, modification
// du 16/12) : toute forme d'import statique suivie, les formes illisibles
// refusées, et les listes du script égales à la fermeture à la tête.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { importRoots, KNOWN_REFUSALS, MEASURE_PACKAGES, WATCHED_IMPORTS, WATCHED_PATHS } from "../../scripts/score-allowlist.ts";
import { packageName, runtimeClosure } from "../../scripts/runtime-imports.ts";

const watched = (file: string) => WATCHED_PATHS.some((path) => (path.endsWith("/") ? file.startsWith(path) : file === path));

describe("the runtime imports of the watched files, at head", () => {
  const closure = runtimeClosure(ROOT, importRoots(ROOT));

  it("are the list WATCHED_IMPORTS outside the watched folders", () => {
    expect(closure.files.filter((file) => !watched(file))).toEqual([...WATCHED_IMPORTS]);
  });

  it("reach no file of runner/agents/ nor runner/agent-run/, which change between G1 and G2", () => {
    expect(closure.files.filter((file) => file.startsWith("runner/agents/") || file.startsWith("runner/agent-run/"))).toEqual([]);
  });

  it("import the measure packages, whose entries of package-lock.json are watched", () => {
    expect(closure.packages).toEqual([...MEASURE_PACKAGES]);
  });

  it("use no other import that the syntax tree cannot follow than the createRequire of gates/ and oracle/", () => {
    expect(closure.refusals).toEqual([...KNOWN_REFUSALS]);
  });
});

describe("the reading of the imports on the syntax tree", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  // Un petit projet aux options de tsconfig.json du dépôt.
  const project = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "mb-imports-"));
    dirs.push(dir);
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { module: "NodeNext", moduleResolution: "NodeNext", allowImportingTsExtensions: true, verbatimModuleSyntax: true, noEmit: true }, include: ["**/*.ts"] }));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return dir;
  };

  it("follows every static form, and skips only the whole type imports", () => {
    const dir = project({
      "root.ts": [
        "import {\n  a,\n  b,\n} from './multiline.ts';",
        'import "./side-effect.ts";',
        'import * as all from "./namespace.ts";',
        'import { type T, c } from "./partly-typed.ts";',
        'import type { U } from "./type-only.ts";',
        'export * from "./star.ts";',
        'export { d } from "./reexport.ts";',
        'export type { V } from "./type-reexport.ts";',
        "const lazy = await import(`./template.ts`);",
        'const other = await import("./literal.ts");',
        'import ajv from "ajv";',
        'import { test } from "@playwright/test/reporter";',
        'import { readFileSync } from "node:fs";',
        "export { a, b, all, c, lazy, other, ajv, test, readFileSync };",
      ].join("\n"),
      ...Object.fromEntries(["multiline", "side-effect", "namespace", "partly-typed", "type-only", "star", "reexport", "type-reexport", "template", "literal"].map((name) => [`${name}.ts`, "export const a = 1, b = 1, c = 1, d = 1;\nexport type T = 1; export type U = 1; export type V = 1;\n"])),
    });
    const closure = runtimeClosure(dir, ["root.ts"]);
    expect(closure.files).toEqual(["literal.ts", "multiline.ts", "namespace.ts", "partly-typed.ts", "reexport.ts", "root.ts", "side-effect.ts", "star.ts", "template.ts"]);
    expect(closure.packages).toEqual(["@playwright/test", "ajv"]);
    expect(closure.refusals).toEqual([]);
  });

  it("refuses a computed import(), createRequire and an import of a file that is not .ts", () => {
    const dir = project({
      "root.ts": [
        'import { createRequire } from "node:module";',
        'import data from "./data.json" with { type: "json" };',
        'import legacy from "./legacy.js";',
        'const name = "./computed.ts";',
        "const computed = await import(name);",
        "export { createRequire, data, legacy, computed };",
      ].join("\n"),
    });
    expect(runtimeClosure(dir, ["root.ts"]).refusals).toEqual([
      "root.ts: createRequire",
      "root.ts: createRequire",
      "root.ts: import() of a computed module",
      "root.ts: imports ./data.json, which is not a .ts file",
      "root.ts: imports ./legacy.js, which is not a .ts file",
    ]);
  });

  it("fails on an import of a file that does not exist", () => {
    const dir = project({ "root.ts": 'import "./missing.ts";\n' });
    expect(() => runtimeClosure(dir, ["root.ts"])).toThrow("missing.ts is imported and does not exist");
  });

  it("names a package without its subpath", () => {
    expect(["ajv", "ajv/dist/2020", "@playwright/test", "@playwright/test/reporter"].map(packageName)).toEqual(["ajv", "ajv", "@playwright/test", "@playwright/test"]);
  });
});
