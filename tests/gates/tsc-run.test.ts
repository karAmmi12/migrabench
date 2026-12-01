// Analyse des sorties de tsc (gates/tools/tsc/run.mjs) : erreurs, fichiers
// du candidat vérifiés et `strict`. Les run.json sont de vraies sorties de la
// porte (tests/fixtures/probe136-72965f2/PROVENANCE.md) ; un test qui en
// change un part d'une copie et ne change que le champ regardé.
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { referencePath } from "../../gates/tools/tsc/run.mjs";
import { readTscRun, type TscRun } from "../../gates/tsc.ts";
import { readJsonFixture } from "../real-fixtures.ts";

const run = (name: string) => readJsonFixture<TscRun>(`probe136-72965f2/${name}.json`);

describe("readTscRun, project mode", () => {
  it("reads each error, the files of the candidate in the program, without node_modules, and strict", () => {
    expect(readTscRun(run("run-project"))).toEqual({
      errors: [
        "src/a.ts(2,1): error TS2578: Unused '@ts-expect-error' directive.",
        "src/a.ts(4,61): error TS2322: Type 'number' is not assignable to type 'string'.",
        "src/a.ts(5,14): error TS2322: Type 'string' is not assignable to type 'number'.",
      ],
      checkedFiles: ["src/a.ts", "src/b.ts"],
      strict: true,
    });
  });

  it("counts as checked only the TypeScript sources of the candidate, not its JavaScript, JSON or declaration files", () => {
    const changed = run("run-project");
    changed.check.stdout += ["/candidate/src/plain.js", "/candidate/package.json", "/candidate/src/types.d.ts", "/candidate/src/c.mts", "/candidate/src/d.cts", "/candidate/src/e.d.mts", ""].join("\n");
    expect(readTscRun(changed).checkedFiles).toEqual(["src/a.ts", "src/b.ts", "src/c.mts", "src/d.cts"]);
  });

  it("reads strict as false when the resolved configuration does not set it", () => {
    const changed = run("run-project");
    const config = changed.configs[0];
    if (config === undefined) throw new Error("the copy has no configuration");
    config.showConfig.stdout = config.showConfig.stdout.replace('"strict": true', '"strict": false');
    expect(readTscRun(changed).strict).toBe(false);
  });
});

describe("readTscRun, build mode (Vite template)", () => {
  it("reads the error of a referenced project and the files of both referenced projects", () => {
    expect(readTscRun(run("run-vite"))).toEqual({
      errors: ["src/App.tsx(125,14): error TS2322: Type 'string' is not assignable to type 'number'."],
      checkedFiles: ["src/App.tsx", "src/main.tsx", "vite.config.ts"],
      // Le gabarit ne pose pas `strict` ; la racine, sans fichiers, ne compte pas.
      strict: false,
    });
  });

  it("counts an error without a file once, not its indented lines", () => {
    expect(readTscRun(run("run-vite-no-deps")).errors).toEqual([
      "error TS2688: Cannot find type definition file for 'vite/client'.",
      "error TS2688: Cannot find type definition file for 'node'.",
    ]);
  });

  it("reads strict as true only when every project with files sets it", () => {
    const changed = run("run-vite");
    for (const config of changed.configs.slice(1)) config.showConfig.stdout = config.showConfig.stdout.replace('"compilerOptions": {', '"compilerOptions": {\n        "strict": true,');
    expect(readTscRun(changed).strict).toBe(true);
    const one = changed.configs[2];
    if (one === undefined) throw new Error("the copy has no third configuration");
    one.showConfig.stdout = one.showConfig.stdout.replace('"strict": true', '"strict": false');
    expect(readTscRun(changed).strict).toBe(false);
  });
});

describe("readTscRun, tsc that stops without a type error", () => {
  it("refuses a run killed by a signal", () => {
    const changed = run("run-project");
    changed.check = { ...changed.check, code: -1, signal: "SIGKILL", stdout: "" };
    expect(() => readTscRun(changed)).toThrow("tsc stopped without a type error (code -1, signal SIGKILL)");
  });

  it("refuses a failing run that reports no error", () => {
    const changed = run("run-project");
    changed.check = { ...changed.check, code: 134, stdout: "", stderr: "fatal error: out of memory" };
    expect(() => readTscRun(changed)).toThrow("out of memory");
  });
});

// Chemin d'une référence de projet, résolu par gates/tools/tsc/run.mjs comme
// tsc le fait : relatif au tsconfig qui la porte, ou absolu.
describe("referencePath", () => {
  it("resolves a relative reference from its tsconfig, and a folder to its tsconfig.json", async () => {
    const root = await mkdtemp(join(tmpdir(), "mb-tsc-ref-"));
    try {
      await mkdir(join(root, "shared"));
      expect(referencePath(root, "app/tsconfig.json", "../shared")).toBe("shared/tsconfig.json");
      expect(referencePath(root, "tsconfig.json", "./tsconfig.app.json")).toBe("tsconfig.app.json");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keeps an absolute reference absolute", async () => {
    const root = await mkdtemp(join(tmpdir(), "mb-tsc-ref-"));
    try {
      await mkdir(join(root, "shared"));
      expect(referencePath(root, "app/tsconfig.json", join(root, "shared"))).toBe("shared/tsconfig.json");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
