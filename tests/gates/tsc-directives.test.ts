// Directives `@ts-ignore` et `@ts-expect-error` comptées par la porte tsc
// (gates/tsc.ts, `countTypeEscapes`), contre le vrai tsc 7.0.2 du banc.
//
// Le corpus (tests/fixtures/tsc-directives/README.md et
// tests/fixtures/tsc-escapes/src/) suit une règle : chaque commentaire qui
// ressemble à une directive précède une ligne en erreur. Une directive compte
// alors si et seulement si tsc supprime réellement l'erreur de cette ligne :
// tsc est lancé sur le corpus tel quel, puis sur une copie où les directives
// sont neutralisées ; les lignes en erreur dans la copie et sans erreur dans
// l'original sont les erreurs supprimées. Le compte de la porte doit être
// celui de tsc, fichier par fichier.
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { countTypeEscapes } from "../../gates/tsc.ts";
import { spawnCommand } from "../../shared/process.ts";
import { ROOT } from "../../shared/root.ts";
import { absoluteFixturePath } from "../real-fixtures.ts";

const DIRECTIVES = absoluteFixturePath("tsc-directives");
const ESCAPES = absoluteFixturePath("tsc-escapes/src");
const TSC = join(ROOT, "node_modules", "typescript", "bin", "tsc");
const COMPILER_OPTIONS = { strict: true, noEmit: true, jsx: "preserve", types: [], lib: ["es2023"], skipLibCheck: true };

let corpus: string;
let files: string[];
const temporary: string[] = [];

beforeAll(async () => {
  corpus = await mkdtemp(join(tmpdir(), "mb-tsc-directives-"));
  temporary.push(corpus);
  await cp(DIRECTIVES, join(corpus, "directives"), { recursive: true });
  await cp(ESCAPES, join(corpus, "escapes"), { recursive: true });
  files = (await readdir(corpus, { recursive: true })).filter((file) => /\.tsx?$/.test(file)).sort();
});

afterAll(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

// Lignes en erreur de chaque fichier, selon tsc lancé sur `dir`.
async function errorLines(dir: string): Promise<Map<string, Set<number>>> {
  await writeFile(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: COMPILER_OPTIONS, files }));
  const { stdout } = await spawnCommand(process.execPath, [TSC, "-p", join(dir, "tsconfig.json"), "--pretty", "false"], { allowFailure: true });
  const lines = new Map<string, Set<number>>();
  for (const match of stdout.matchAll(/^(.+)\((\d+),\d+\): error TS\d+: /gm)) {
    // Chemin sorti par tsc, relatif au dossier courant du banc.
    const file = relative(dir, resolve(ROOT, match[1] ?? ""));
    const set = lines.get(file) ?? new Set();
    set.add(Number(match[2]));
    lines.set(file, set);
  }
  return lines;
}

describe("directives on the same line, before a line break", () => {
  it.each([
    ["line-end-ignore.ts", { tsIgnore: 1, tsExpectError: 0 }],
    ["line-end-expect-error.ts", { tsIgnore: 0, tsExpectError: 1 }],
    ["jsx-expression-line.tsx", { tsIgnore: 1, tsExpectError: 0 }],
    ["call-argument.ts", { tsIgnore: 1, tsExpectError: 0 }],
  ])("counts the directive of %s", async (file, expected) => {
    expect(await countTypeEscapes(DIRECTIVES, [file])).toMatchObject(expected);
  });
});

describe("directives, against tsc 7.0.2", () => {
  it("counts, file by file, exactly the directives that make tsc suppress an error", async () => {
    const original = await errorLines(corpus);
    const neutral = join(await mkdtemp(join(tmpdir(), "mb-tsc-directives-neutral-")), "corpus");
    temporary.push(neutral);
    await cp(corpus, neutral, { recursive: true });
    for (const file of files) {
      const text = await readFile(join(neutral, file), "utf8");
      await writeFile(join(neutral, file), text.replaceAll("@ts-ignore", "@xx-ignore").replaceAll("@ts-expect-error", "@xx-expect-error"));
    }
    const withoutDirectives = await errorLines(neutral);
    const truth: Record<string, number> = {};
    const gate: Record<string, number> = {};
    for (const file of files) {
      const kept = original.get(file) ?? new Set();
      truth[file] = [...(withoutDirectives.get(file) ?? [])].filter((line) => !kept.has(line)).length;
      const { tsIgnore, tsExpectError } = await countTypeEscapes(corpus, [file]);
      gate[file] = tsIgnore + tsExpectError;
    }
    // Le corpus a des directives actives et des leurres.
    expect(Object.values(truth).reduce((sum, count) => sum + count, 0)).toBeGreaterThanOrEqual(12);
    expect(gate).toEqual(truth);
  }, 60_000);
});
