// Porte tsc sur un vrai conteneur de l'image d'exécution (#136) : le
// TypeScript du banc installé par la préparation, puis lancé sans réseau.
// - le gabarit Vite, dont le tsconfig.json ne vérifie rien lui-même et
//   référence deux projets, avec une erreur de type dans un fichier
//   référencé (tests/fixtures/tsc-vite-template/PROVENANCE.md) : il échoue ;
// - le candidat d'essai, sans tsconfig.json à la racine : non évaluable, et
//   le constat dit pourquoi ;
// - les petits candidats de tests/fixtures/tsc-candidates/README.md, trouvés
//   par la revue séparée de la PR #176.
// Chaque examen laisse intacts le dossier remis et la copie construite.
import { createHash } from "node:crypto";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GateContext } from "../../gates/context.ts";
import type { GateResult } from "../../gates/result.ts";
import { installTsc, tscGate } from "../../gates/tsc.ts";
import { NPM_REGISTRY } from "../../runner/build.ts";
import { buildRuntimeImage, RUNTIME_IMAGE } from "../../runner/candidate-runtime.ts";
import { containerUser, dockerUser } from "../../runner/container-user.ts";
import { spawnCommand } from "../../shared/process.ts";
import { ROOT } from "../../shared/root.ts";
import { absoluteFixturePath } from "../real-fixtures.ts";

const VITE = absoluteFixturePath("tsc-vite-template/candidate");
const TRIAL = join(ROOT, "fixtures/trial-candidates/claude-code-20261126/candidate");
const CANDIDATES = absoluteFixturePath("tsc-candidates");
const user = containerUser(process.getuid?.(), process.getgid?.());

const temporary: string[] = [];
let builtVite: string;
// TypeScript du banc, installé une fois par la préparation de la porte, puis
// copié pour chaque examen (l'examen supprime son dossier d'outils).
let installed: string;

function context(candidateDir: string, builtCopyDir: string, rawDir: string): GateContext {
  return {
    candidateUrl: "http://127.0.0.1:8100",
    candidateDir,
    builtCopyDir,
    fetchedDir: "",
    rawDir,
    oracle: { resultFile: "", harFiles: [] },
    internalApi: { get: () => Promise.reject(new Error("not used by the tsc gate")) },
    browserToken: "",
    runtime: { image: RUNTIME_IMAGE, user, memoryBytes: 4 * 1024 ** 3, cpus: 2 },
    restartLegacy: () => Promise.reject(new Error("not used by the tsc gate")),
    signal: new AbortController().signal,
  };
}

async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mb-tsc-stack-"));
  temporary.push(dir);
  return dir;
}

// Empreinte d'un dossier : chaque chemin, avec le contenu de chaque fichier ou
// la cible de chaque lien.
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

// Examine un candidat avec une copie du TypeScript installé, et vérifie que
// ni le dossier remis ni la copie construite ne changent.
async function examine(candidateDir: string, builtCopyDir = candidateDir): Promise<GateResult | undefined> {
  const before = [await treeDigest(candidateDir), await treeDigest(builtCopyDir)];
  const tools = join(await temporaryDir(), "tools");
  await cp(installed, tools, { recursive: true, verbatimSymlinks: true });
  const [result] = await tscGate.examine(context(candidateDir, builtCopyDir, await temporaryDir()), tools);
  expect([await treeDigest(candidateDir), await treeDigest(builtCopyDir)]).toEqual(before);
  return result;
}

async function copyOf(name: string): Promise<string> {
  const dir = join(await temporaryDir(), name);
  await cp(join(CANDIDATES, name), dir, { recursive: true });
  return dir;
}

beforeAll(async () => {
  await buildRuntimeImage();
  // Copie construite du gabarit : ses dépendances installées comme par la
  // phase de construction, sans script d'installation.
  builtVite = join(await temporaryDir(), "candidate");
  await cp(VITE, builtVite, { recursive: true });
  const install = ["run", "--rm", "--user", dockerUser(user), "--network", "bridge", "--env", "HOME=/tmp", "--env", `npm_config_registry=${NPM_REGISTRY}`, "--volume", `${builtVite}:/candidate`, "--workdir", "/candidate", RUNTIME_IMAGE];
  await spawnCommand("docker", [...install, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
  const installContext = context(VITE, builtVite, await temporaryDir());
  installed = await installTsc(installContext);
  temporary.push(installed);
}, 300_000);

afterAll(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("tsc gate, in the runtime image", () => {
  it("fails the Vite template on a type error in a referenced project", async () => {
    const result = await examine(VITE, builtVite);
    expect(result).toMatchObject({ gate: "tsc", name: "type-check", kind: "judged", outcome: "failed", examined: 3 });
    expect(result?.findings).toEqual(["src/App.tsx(125,14): error TS2322: Type 'string' is not assignable to type 'number'."]);
    expect(result?.values).toMatchObject({ errors: 1, checkedFiles: 3, projects: 3, strict: 0, tsFiles: 3, excludedFromProgram: 0 });
    expect(Object.keys(result?.raw ?? {})).toEqual(["gates/tsc/run.json"]);
  }, 300_000);

  it("rates the trial candidate, without a tsconfig.json at its root, not evaluable, and says why", async () => {
    const result = await examine(TRIAL);
    expect(result).toMatchObject({ outcome: "not-evaluable", examined: 0 });
    expect(result?.findings).toEqual(["pas de tsconfig.json à la racine ; tsconfig.client.json et tsconfig.server.json présents mais non lus"]);
    expect(result?.values).toMatchObject({ errors: 0, checkedFiles: 0, tsFiles: 20 });
  }, 300_000);

  it("passes a valid TypeScript project", async () => {
    const result = await examine(await copyOf("passing"));
    expect(result).toMatchObject({ outcome: "passed", examined: 1, findings: [] });
    expect(result?.values).toMatchObject({ errors: 0, checkedFiles: 1, projects: 1, strict: 1, tsFiles: 1, excludedFromProgram: 0 });
  }, 300_000);

  it("passes a valid root with files that references a composite project", async () => {
    const result = await examine(await copyOf("composite"));
    expect(result).toMatchObject({ outcome: "passed", examined: 2, findings: [] });
  }, 300_000);

  it("fails a type error under \"noCheck\": true in tsconfig.json", async () => {
    const result = await examine(await copyOf("nocheck-project"));
    expect(result).toMatchObject({ outcome: "failed", findings: ["src/index.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'."] });
  }, 300_000);

  it("fails a type error under \"noCheck\": true in a referenced project", async () => {
    const result = await examine(await copyOf("nocheck-build"));
    expect(result).toMatchObject({ outcome: "failed", findings: ["sub/index.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'."] });
  }, 300_000);

  it("rates a program without TypeScript source, only JavaScript and declarations, not evaluable", async () => {
    const result = await examine(await copyOf("js-only"));
    expect(result).toMatchObject({ outcome: "not-evaluable", examined: 0 });
    expect(result?.values).toMatchObject({ checkedFiles: 0, tsFiles: 1 });
  }, 300_000);

  it("fails a type error that a stale .tsbuildinfo of the candidate says is clean", async () => {
    const dir = await copyOf("incremental");
    // Le cache écrit par le vrai tsc, puis vidé de ses diagnostics : un
    // cache périmé ou forgé.
    const tools = ["--volume", `${installed}:/tools:ro`, "--volume", `${dir}:/candidate`, "--workdir", "/candidate"];
    const first = await spawnCommand("docker", ["run", "--rm", "--user", dockerUser(user), "--network", "none", ...tools, RUNTIME_IMAGE, "node", "/tools/node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false", "-p", "tsconfig.json"], { allowFailure: true });
    expect(first.stdout).toContain("error TS2322");
    const cache = join(dir, "tsconfig.tsbuildinfo");
    const info = JSON.parse(await readFile(cache, "utf8")) as Record<string, unknown>;
    expect(info).toHaveProperty("semanticDiagnosticsPerFile");
    delete info.semanticDiagnosticsPerFile;
    await writeFile(cache, JSON.stringify(info));
    const result = await examine(dir);
    expect(result).toMatchObject({ outcome: "failed", findings: ["src/index.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'."] });
  }, 300_000);

  it("fails an illegible tsconfig.json on the error that tsc reports", async () => {
    // tsc lit ce qu'il peut du fichier, signale l'erreur, et vérifie les
    // fichiers de son `include` par défaut.
    const result = await examine(await copyOf("illegible"));
    expect(result).toMatchObject({ outcome: "failed", examined: 1 });
    expect(result?.findings).toEqual(["tsconfig.json(2,1): error TS1005: '}' expected."]);
  }, 300_000);
});
