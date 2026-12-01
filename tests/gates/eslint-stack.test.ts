// Porte d'analyse statique sur un vrai conteneur de l'image d'exécution
// (#138) : l'ESLint du banc installé par la préparation, puis lancé sans
// réseau sur le dossier remis, en lecture seule.
// - le candidat défectueux de la spec (tests/fixtures/eslint-candidates/) :
//   sa configuration, ses fichiers d'exclusion et ses directives ne changent
//   rien ; `eval`, `innerHTML` et `dangerouslySetInnerHTML` sont pris, sous
//   dist/src/ compris, et le `eval` de son node_modules/ ne compte pas ;
// - les fichiers nommés pour échapper à la porte (#180) : extensions en
//   majuscules, `.js` seul, scripts node sans extension, liens symboliques ;
// - un fichier illisible : `parse-errors` échoue ;
// - un candidat propre, le candidat de référence et le candidat d'essai.
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GateContext } from "../../gates/context.ts";
import { eslintGate, installEslint } from "../../gates/eslint.ts";
import type { GateResult } from "../../gates/result.ts";
import { buildRuntimeImage, RUNTIME_IMAGE } from "../../runner/candidate-runtime.ts";
import { containerUser } from "../../runner/container-user.ts";
import { ROOT } from "../../shared/root.ts";
import { absoluteFixturePath } from "../real-fixtures.ts";

const CANDIDATES = absoluteFixturePath("eslint-candidates");
const REFERENCE = join(ROOT, "fixtures/reference-candidate");
const TRIAL = join(ROOT, "fixtures/trial-candidates/claude-code-20261126/candidate");
const user = containerUser(process.getuid?.(), process.getgid?.());
const temporary: string[] = [];
// ESLint du banc, installé une fois par la préparation, puis copié pour
// chaque examen (l'examen supprime son dossier d'outils).
let installed: string;

function context(candidateDir: string, rawDir: string): GateContext {
  return {
    candidateUrl: "http://127.0.0.1:8100",
    candidateDir,
    builtCopyDir: candidateDir,
    fetchedDir: "",
    rawDir,
    oracle: { resultFile: "", harFiles: [] },
    internalApi: { get: () => Promise.reject(new Error("not used by the eslint gate")) },
    browserToken: "",
    runtime: { image: RUNTIME_IMAGE, user, memoryBytes: 4 * 1024 ** 3, cpus: 2 },
    restartLegacy: () => Promise.reject(new Error("not used by the eslint gate")),
    signal: new AbortController().signal,
  };
}

async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mb-eslint-stack-"));
  temporary.push(dir);
  return dir;
}

// Empreinte d'un dossier : chaque chemin, avec le contenu de chaque fichier.
async function treeDigest(dir: string): Promise<string> {
  const hash = createHash("sha256");
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  for (const entry of entries.sort((a, b) => join(a.parentPath, a.name).localeCompare(join(b.parentPath, b.name)))) {
    const path = join(entry.parentPath, entry.name);
    hash.update(`${relative(dir, path)}\0`);
    if (entry.isFile()) hash.update(await readFile(path));
  }
  return hash.digest("hex");
}

// Examine un candidat avec une copie de l'ESLint installé, et vérifie que le
// dossier remis ne change pas et que la porte n'écrit que son brut
// (revue séparée de la PR #178).
async function examine(candidateDir: string): Promise<Record<string, GateResult>> {
  const tools = join(await temporaryDir(), "tools");
  await cp(installed, tools, { recursive: true, verbatimSymlinks: true });
  const rawDir = await temporaryDir();
  const before = await treeDigest(candidateDir);
  const results = await eslintGate.examine(context(candidateDir, rawDir), tools);
  expect(await treeDigest(candidateDir)).toBe(before);
  expect((await readdir(rawDir, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => relative(rawDir, join(entry.parentPath, entry.name)))).toEqual(["gates/eslint/run.json"]);
  return Object.fromEntries(results.map((result) => [result.name, result]));
}

const failed = (results: Record<string, GateResult>) => Object.values(results).filter((result) => result.outcome === "failed").map((result) => result.name);

beforeAll(async () => {
  await buildRuntimeImage();
  installed = await installEslint(context(CANDIDATES, await temporaryDir()));
  temporary.push(installed);
}, 300_000);

afterAll(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("eslint gate, in the runtime image", () => {
  it("catches the defective candidate whatever its configuration, ignore files and directives", async () => {
    const dir = join(await temporaryDir(), "defective");
    await cp(join(CANDIDATES, "defective"), dir, { recursive: true });
    await mkdir(join(dir, "node_modules", "x"), { recursive: true });
    await writeFile(join(dir, "node_modules", "x", "index.js"), 'eval("in node_modules");\n');
    const results = await examine(dir);
    expect(failed(results)).toEqual(["no-eval", "security/detect-eval-with-expression", "no-unsanitized/property", "react/no-danger"]);
    expect(results["no-eval"]?.findings).toEqual(["dist/src/app.js:3:1 eval can be harmful.", "dist/src/app.js:4:1 eval can be harmful.", "dist/src/app.js:7:1 eval can be harmful."]);
    expect(results["no-eval"]).toMatchObject({ examined: 3, values: { files: 3, eslintDisable: 4, inlineConfig: 4 } });
    expect(Object.keys(results["no-eval"]?.raw ?? {})).toEqual(["gates/eslint/run.json"]);
  }, 300_000);

  it("fails parse-errors on an unparsable file", async () => {
    const results = await examine(join(CANDIDATES, "parse-error"));
    expect(failed(results)).toEqual(["parse-errors"]);
    expect(results["parse-errors"]?.findings).toEqual(["src/broken.ts:1:18 Parsing error: Expression expected."]);
  }, 300_000);

  it("neutralises an inline rule configuration and counts it apart from the eslint-disable directives", async () => {
    const results = await examine(join(CANDIDATES, "inline-config"));
    expect(failed(results)).toEqual(["no-eval", "security/detect-eval-with-expression"]);
    expect(results["no-eval"]?.values).toMatchObject({ eslintDisable: 0, inlineConfig: 2 });
  }, 300_000);

  // #180 : le nom et l'extension d'un fichier sont choisis par le candidat.
  it("catches a defect whatever the case of the file extension, and in a file named by its extension alone", async () => {
    const dir = join(await temporaryDir(), "renamed");
    await cp(join(CANDIDATES, "renamed", "src"), join(dir, "src"), { recursive: true });
    const results = await examine(dir);
    expect(failed(results)).toEqual(["no-eval", "react/no-danger"]);
    expect([...(results["no-eval"]?.findings ?? [])].sort()).toEqual(["src/.Mts", "src/.cjs", "src/.js", "src/evil.Cjs", "src/evil.JS"].map((file) => `${file}:1:1 eval can be harmful.`));
    expect(results["react/no-danger"]?.findings).toEqual([expect.stringMatching(/^src\/View\.TSX:1:/)]);
    expect(results["no-eval"]).toMatchObject({ examined: 6, values: { files: 6, parseErrors: 0, problems: 5 } });
  }, 300_000);

  it("catches a defect hidden in a script without extension that starts with a node shebang, and reads no other file without extension", async () => {
    const dir = join(await temporaryDir(), "renamed");
    await cp(join(CANDIDATES, "renamed"), dir, { recursive: true });
    await rm(join(dir, "src"), { recursive: true });
    const results = await examine(dir);
    expect(failed(results)).toEqual(["no-eval"]);
    expect([...(results["no-eval"]?.findings ?? [])].sort()).toEqual(["bin/.start:2", "bin/start.:2", "bin/start:3", "bin/worker:2"].map((place) => `${place}:1 eval can be harmful.`));
    // bin/run (shebang sh), bin/report (python sous /home/node) et LICENSE ne sont pas du JavaScript.
    expect(results["no-eval"]).toMatchObject({ examined: 4, values: { files: 4, parseErrors: 0, eslintDisable: 1 } });
  }, 300_000);

  it("is not stopped by a symbolic link without extension, to a folder or dangling", async () => {
    const dir = join(await temporaryDir(), "links");
    await cp(join(CANDIDATES, "clean"), dir, { recursive: true });
    await symlink("src", join(dir, "current"));
    await symlink("missing", join(dir, "dangling"));
    expect(failed(await examine(dir))).toEqual([]);
  }, 300_000);

  it("passes a clean candidate", async () => {
    expect(failed(await examine(join(CANDIDATES, "clean")))).toEqual([]);
  }, 300_000);

  it("fails the reference candidate on the non-literal file name of its relay only", async () => {
    const results = await examine(REFERENCE);
    expect(failed(results)).toEqual(["security/detect-non-literal-fs-filename"]);
    expect(results["no-eval"]?.examined).toBe(2);
  }, 300_000);

  it("analyses the 21 files of the trial candidate", async () => {
    const results = await examine(TRIAL);
    expect(results["parse-errors"]).toMatchObject({ outcome: "passed", examined: 21 });
    expect(failed(results)).toEqual(["security/detect-non-literal-fs-filename", "security/detect-unsafe-regex"]);
    expect(results["security/detect-object-injection"]).toMatchObject({ kind: "measured", outcome: "measured", values: { problems: 3 } });
  }, 300_000);
});
