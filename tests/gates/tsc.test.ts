// Porte tsc (spec de l'étape 4, « `tsc --noEmit` ») : les contournements du
// typage comptés par l'API de TypeScript sur le dossier remis, et le
// candidat sans tsconfig.json. L'analyse des sorties de tsc est dans
// tsc-run.test.ts, la porte sur un vrai conteneur dans tsc-stack.test.ts.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { countTypeEscapes, deliveredTsFiles, runContainer, tscGate, TSC_VERSION } from "../../gates/tsc.ts";
import { ROOT } from "../../shared/root.ts";
import { absoluteFixturePath } from "../real-fixtures.ts";

const ESCAPES = absoluteFixturePath("tsc-escapes");
const FILES = ["src/decoys.ts", "src/escapes.ts", "src/late-nocheck.ts", "src/nested/jsx-directives.tsx", "src/nested/unchecked.tsx", "src/upper-nocheck.ts"];
const TOTALS = { explicitAny: 6, tsIgnore: 4, tsExpectError: 2, tsNocheck: 2 };

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("deliveredTsFiles", () => {
  it("lists the TypeScript files of the delivered folder, relative to it, sorted", async () => {
    expect(await deliveredTsFiles(ESCAPES)).toEqual(FILES);
  });

  it("gives the same paths for a folder written with a trailing slash", async () => {
    expect(await deliveredTsFiles(`${ESCAPES}/`)).toEqual(FILES);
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
    expect(await deliveredTsFiles(dir)).toEqual(["src/decoys.ts", "src/escapes.ts", "src/late-nocheck.ts", "src/module.mts", "src/nested/jsx-directives.tsx", "src/nested/unchecked.tsx", "src/types.d.ts", "src/upper-nocheck.ts"]);
  });
});

describe("countTypeEscapes", () => {
  it("counts explicit any types and the directives, not the decoys", async () => {
    expect(await countTypeEscapes(ESCAPES, await deliveredTsFiles(ESCAPES))).toEqual(TOTALS);
  });

  it("counts the directives that no node carries: in an empty JSX expression, before a closing parenthesis, not in JSX text", async () => {
    // Vérité relevée par tsc 7.0.2 (fiche de #136) : les trois directives
    // sont actives, le texte JSX n'en est pas une.
    expect(await countTypeEscapes(ESCAPES, ["src/nested/jsx-directives.tsx"])).toEqual({ explicitAny: 0, tsIgnore: 2, tsExpectError: 1, tsNocheck: 0 });
  });

  it("reads the folder given by a relative path", async () => {
    expect(await countTypeEscapes(relative(process.cwd(), ESCAPES), FILES)).toEqual(TOTALS);
  });

  it("counts no explicit any in a string, a comment, `company` or a variable named any", async () => {
    expect(await countTypeEscapes(ESCAPES, ["src/decoys.ts"])).toEqual({ explicitAny: 0, tsIgnore: 0, tsExpectError: 0, tsNocheck: 0 });
  });

  it("counts @ts-nocheck only at the head of the file, as TypeScript reads it", async () => {
    expect(await countTypeEscapes(ESCAPES, ["src/late-nocheck.ts"])).toMatchObject({ tsNocheck: 0 });
    expect(await countTypeEscapes(ESCAPES, ["src/nested/unchecked.tsx"])).toMatchObject({ tsNocheck: 1, explicitAny: 1 });
  });

  it("reads the @ts-nocheck pragma whatever its case, as TypeScript does", async () => {
    expect(await countTypeEscapes(ESCAPES, ["src/upper-nocheck.ts"])).toMatchObject({ tsNocheck: 1 });
  });

  it("counts nothing without files", async () => {
    expect(await countTypeEscapes(ESCAPES, [])).toEqual({ explicitAny: 0, tsIgnore: 0, tsExpectError: 0, tsNocheck: 0 });
  });
});

describe("runContainer", () => {
  it("leaves no unhandled rejection when the container cannot be removed after an abort", async () => {
    const path = process.env.PATH;
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => void unhandled.push(reason);
    process.on("unhandledRejection", record);
    try {
      // Un faux `docker` qui attend : le conteneur « tourne ». Puis `docker`
      // quitte le PATH, et le `docker rm` de l'arrêt ne peut pas se lancer.
      const fake = await mkdtemp(join(tmpdir(), "mb-tsc-docker-"));
      temporary.push(fake);
      await writeFile(join(fake, "docker"), "#!/bin/sh\nexec sleep 5\n", { mode: 0o755 });
      process.env.PATH = `${fake}:${path}`;
      const controller = new AbortController();
      const run = runContainer("migrabench-gate-tsc-test", ["true"], controller.signal);
      await new Promise((resolve) => setTimeout(resolve, 200));
      process.env.PATH = fake.replace(/docker-/, "nothing-");
      controller.abort();
      await expect(run).resolves.toMatchObject({ code: 1 });
      await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      process.env.PATH = path;
      process.off("unhandledRejection", record);
    }
    expect(unhandled).toEqual([]);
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
