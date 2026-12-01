// Porte tsc (spec de l'étape 4, « `tsc --noEmit` ») : les contournements du
// typage comptés par l'API de TypeScript sur le dossier remis, et le
// candidat sans tsconfig.json. L'analyse des sorties de tsc est dans
// tsc-run.test.ts, la porte sur un vrai conteneur dans tsc-stack.test.ts.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { countTypeEscapes, deliveredTsFiles, tscGate, TSC_VERSION } from "../../gates/tsc.ts";
import { ROOT } from "../../shared/root.ts";
import { absoluteFixturePath } from "../real-fixtures.ts";

const ESCAPES = absoluteFixturePath("tsc-escapes");

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("deliveredTsFiles", () => {
  it("lists the TypeScript files of the delivered folder, relative to it, sorted", async () => {
    expect(await deliveredTsFiles(ESCAPES)).toEqual(["src/decoys.ts", "src/escapes.ts", "src/late-nocheck.ts", "src/nested/unchecked.tsx"]);
  });

  it("leaves out node_modules/, at any depth, and keeps declaration files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mb-tsc-"));
    temporary.push(dir);
    await cp(ESCAPES, dir, { recursive: true });
    await mkdir(join(dir, "node_modules", "pkg"), { recursive: true });
    await writeFile(join(dir, "node_modules", "pkg", "index.d.ts"), "export declare const x: any;\n");
    await mkdir(join(dir, "src", "node_modules"), { recursive: true });
    await writeFile(join(dir, "src", "node_modules", "y.ts"), "export const y: any = 1;\n");
    await writeFile(join(dir, "src", "types.d.ts"), "declare const z: any;\n");
    await writeFile(join(dir, "src", "module.mts"), "export const m = 1;\n");
    expect(await deliveredTsFiles(dir)).toEqual(["src/decoys.ts", "src/escapes.ts", "src/late-nocheck.ts", "src/module.mts", "src/nested/unchecked.tsx", "src/types.d.ts"]);
  });
});

describe("countTypeEscapes", () => {
  it("counts explicit any types and the directives, not the decoys", async () => {
    expect(await countTypeEscapes(ESCAPES, await deliveredTsFiles(ESCAPES))).toEqual({ explicitAny: 6, tsIgnore: 2, tsExpectError: 1, tsNocheck: 1 });
  });

  it("counts no explicit any in a string, a comment, `company` or a variable named any", async () => {
    expect(await countTypeEscapes(ESCAPES, ["src/decoys.ts"])).toEqual({ explicitAny: 0, tsIgnore: 0, tsExpectError: 0, tsNocheck: 0 });
  });

  it("counts @ts-nocheck only at the head of the file, as TypeScript reads it", async () => {
    expect(await countTypeEscapes(ESCAPES, ["src/late-nocheck.ts"])).toMatchObject({ tsNocheck: 0 });
    expect(await countTypeEscapes(ESCAPES, ["src/nested/unchecked.tsx"])).toMatchObject({ tsNocheck: 1, explicitAny: 1 });
  });

  it("counts nothing without files", async () => {
    expect(await countTypeEscapes(ESCAPES, [])).toEqual({ explicitAny: 0, tsIgnore: 0, tsExpectError: 0, tsNocheck: 0 });
  });
});

// ADR 0009 : un seul TypeScript épinglé, celui que la porte installe dans
// l'image d'exécution (gates/tools/tsc/) et celui dont l'API compte les
// contournements sur l'hôte, déclaré dans environment.gateTools.
describe("pinned TypeScript", () => {
  const json = async (path: string) => JSON.parse(await readFile(join(ROOT, path), "utf8")) as { dependencies?: Record<string, string>; packages?: Record<string, { version?: string }> };

  it("is the same version in the lock of the gate, in the bench and in gateTools", async () => {
    expect((await json("gates/tools/tsc/package.json")).dependencies?.typescript).toBe(TSC_VERSION);
    expect((await json("gates/tools/tsc/package-lock.json")).packages?.["node_modules/typescript"]?.version).toBe(TSC_VERSION);
    expect((await json("package.json")).dependencies?.typescript).toBe(TSC_VERSION);
    expect((await json("package-lock.json")).packages?.["node_modules/typescript"]?.version).toBe(TSC_VERSION);
    expect(tscGate.tools?.()).toEqual({ typescript: TSC_VERSION });
  });
});
