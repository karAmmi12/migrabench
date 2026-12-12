// Porte d'audit sur le vrai osv-scanner 2.7.1 (#137) : l'image épinglée, la
// base figée `osv-npm-2026-12-11` (`npm run osv-db`), sans réseau. Chaque
// candidat est d'abord installé par `npm ci --ignore-scripts` dans l'image
// d'exécution, comme l'étape `fetch` de la construction : la porte lit l'arbre
// installé, pas le lock remis (décision de Karim du 01/12).
// - le candidat d'essai : ses paquets installés, aucun avis, tout passe ;
// - le candidat de référence, sans dépendance : évalué, tout passe ;
// - les quatre contournements de la revue séparée de la PR #177 : lock vide
//   et npm-shrinkwrap.json, dépendances locales `file:` (dont un paquet
//   malveillant), version et nom falsifiés dans le lock ;
// - un candidat qui livre un `osv-scanner.toml` pour ignorer un avis : la
//   porte le garde ; le témoin montre que l'outil, lancé sur le dossier,
//   appliquerait ce fichier ;
// - le corpus, lu en direct, et le test différentiel contre le décompte
//   qu'osv-scanner imprime lui-même sur le même lock ;
// - package.json sans lock, avec ou sans dépendance, rien d'installé, et
//   candidat sans package.json.
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditGate, auditResults, cvssRating, OSV_DB, OSV_DB_RAW_KEY, OSV_SCANNER_IMAGE, osvDbDir, prepareAudit, readOsvRun, runOsvScanner } from "../../gates/audit.ts";
import type { GateContext } from "../../gates/context.ts";
import type { GateResult } from "../../gates/result.ts";
import { NPM_REGISTRY } from "../../runner/build.ts";
import { buildRuntimeImage, RUNTIME_IMAGE } from "../../runner/candidate-runtime.ts";
import { containerUser, dockerUser } from "../../runner/container-user.ts";
import { spawnCommand } from "../../shared/process.ts";
import { ROOT } from "../../shared/root.ts";
import { absoluteFixturePath } from "../real-fixtures.ts";

const TRIAL = join(ROOT, "fixtures/trial-candidates/claude-code-20261126/candidate");
const REFERENCE = join(ROOT, "fixtures/reference-candidate");
const CORPUS = absoluteFixturePath("audit-corpus");
const CANDIDATES = absoluteFixturePath("audit-candidates");
const user = containerUser(process.getuid?.(), process.getgid?.());
const temporary: string[] = [];
let dbDir: string;

function context(candidateDir: string, fetchedDir: string, rawDir: string): GateContext {
  return {
    candidateUrl: "http://127.0.0.1:8100",
    candidateDir,
    builtCopyDir: candidateDir,
    fetchedDir,
    rawDir,
    oracle: { resultFile: "", harFiles: [] },
    internalApi: { get: () => Promise.reject(new Error("not used by the audit gate")) },
    browserToken: "",
    runtime: { image: RUNTIME_IMAGE, user, memoryBytes: 4 * 1024 ** 3, cpus: 2 },
    restartLegacy: () => Promise.reject(new Error("not used by the audit gate")),
    signal: new AbortController().signal,
  };
}

async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mb-audit-stack-"));
  temporary.push(dir);
  return dir;
}

// Étape `fetch` de la construction : une copie du candidat, installée par
// `npm ci --ignore-scripts` dans l'image d'exécution.
async function fetched(candidateDir: string): Promise<string> {
  const dir = join(await temporaryDir(), "fetch");
  await cp(candidateDir, dir, { recursive: true });
  const install = await spawnCommand(
    "docker",
    ["run", "--rm", "--user", dockerUser(user), "--network", "bridge", "--env", "HOME=/tmp", "--env", `npm_config_registry=${NPM_REGISTRY}`, "--volume", `${dir}:/candidate`, "--workdir", "/candidate", RUNTIME_IMAGE, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
    { allowFailure: true },
  );
  if (install.code !== 0) throw new Error(`npm ci failed (${install.code}): ${install.stderr}${install.stdout}`);
  return dir;
}

async function examine(candidateDir: string, fetchedDir?: string): Promise<GateResult[]> {
  return auditGate.examine(context(candidateDir, fetchedDir ?? (await fetched(candidateDir)), await temporaryDir()), dbDir);
}

// Décompte imprimé par osv-scanner sous son tableau, lancé sur `dir` monté
// tel quel : son osv-scanner.toml, s'il en a un, s'applique. « No issues
// found » : aucun avis.
async function toolSummary(dir: string): Promise<number[]> {
  const run = await spawnCommand(
    "docker",
    ["run", "--rm", "--user", dockerUser(user), "--network", "none", "--env", "OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY=/db", "--volume", `${dbDir}:/db:ro`, "--volume", `${dir}:/lock:ro`, OSV_SCANNER_IMAGE, "scan", "source", "--offline", "--all-vulns", "--lockfile", "/lock/package-lock.json"],
    { allowFailure: true },
  );
  if (/No issues found/.test(run.stdout)) return [0, 0, 0, 0, 0, 0];
  const summary = /affected by (\d+) known vulnerabilities \((\d+) Critical, (\d+) High, (\d+) Medium, (\d+) Low, (\d+) Unknown\)/.exec(run.stdout);
  if (summary === null) throw new Error(`No summary in the osv-scanner table (code ${run.code}): ${run.stdout}${run.stderr}`);
  return summary.slice(1).map(Number);
}

// Par catégorie : le nom du résultat sans son préfixe `audit/`.
const categoryOf = (result: GateResult) => result.name.replace(/^audit\//, "");
const outcomes = (results: GateResult[]) => Object.fromEntries(results.map((result) => [categoryOf(result), result.outcome]));
const advisories = (results: GateResult[]) => Object.fromEntries(results.map((result) => [categoryOf(result), result.values.advisories]));
const ALL_PASSED = { malicious: "passed", critical: "passed", high: "passed", moderate: "passed", low: "passed", unknown: "passed" };

beforeAll(async () => {
  await buildRuntimeImage();
  dbDir = await prepareAudit(context(TRIAL, "", await temporaryDir()));
}, 300_000);

afterAll(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("audit gate, on the real osv-scanner without network, on the installed tree", () => {
  it("uses the frozen database from npm run osv-db", () => {
    expect(dbDir).toBe(osvDbDir());
  });

  it("passes the trial candidate: its installed packages, no advisory, the database cited by its digest", async () => {
    const results = await examine(TRIAL);
    expect(results.map((result) => result.name)).toEqual(["audit/malicious", "audit/critical", "audit/high", "audit/moderate", "audit/low", "audit/unknown"]);
    expect(outcomes(results)).toEqual(ALL_PASSED);
    expect(results[0]?.examined).toBe(1);
    // Le lock en compte 210 ; npm n'installe pas les paquets optionnels des
    // autres plateformes (166 relevés sur linux/arm64) : le nombre dépend de
    // la plateforme de la construction.
    expect(results[0]?.values).toMatchObject({ advisories: 0, affectedPackages: 0, prodOnly: 0, unreadablePackages: 0 });
    expect(results[0]?.values.packages).toBeGreaterThan(150);
    expect(results[0]?.values.packages).toBeLessThan(210);
    expect(Object.keys(results[0]?.raw ?? {})).toEqual(["gates/audit/installed-lock.json", "gates/audit/run.json", OSV_DB_RAW_KEY]);
    expect(results[0]?.raw[OSV_DB_RAW_KEY]).toBe(`sha256:${OSV_DB.sha256}`);
  }, 300_000);

  it("evaluates the reference candidate, which installs nothing, and passes it", async () => {
    const results = await examine(REFERENCE);
    expect(outcomes(results)).toEqual(ALL_PASSED);
    expect(results[0]).toMatchObject({ examined: 1, values: { packages: 0 } });
  }, 300_000);

  // Revue séparée de la PR #177, bloquants 1 à 3 : ce que npm installe, pas ce que le lock déclare.
  it("finds the critical advisory a package-lock.json without package hides behind npm-shrinkwrap.json", async () => {
    const results = await examine(join(CANDIDATES, "shrinkwrap"));
    expect(results.find((result) => result.name === "audit/critical")?.findings).toEqual(["minimist@1.2.5 GHSA-xvch-5gv4-984h (prod, database_specific.severity CRITICAL)"]);
  }, 300_000);

  it("finds the malicious and the vulnerable packages installed from local file: dependencies", async () => {
    const results = await examine(join(CANDIDATES, "local-file"));
    expect(results.find((result) => result.name === "audit/malicious")?.findings).toEqual(["atez@1.0.0 MAL-2022-1153 (prod, paquet malveillant)"]);
    expect(outcomes(results)).toMatchObject({ malicious: "failed", critical: "failed" });
  }, 300_000);

  it("judges the archive installed, whatever version or name the lock declares", async () => {
    for (const name of ["forged-version", "forged-name"]) {
      const results = await examine(join(CANDIDATES, name));
      expect(results.find((result) => result.name === "audit/critical")?.findings).toEqual(["minimist@1.2.5 GHSA-xvch-5gv4-984h (prod, database_specific.severity CRITICAL)"]);
    }
  }, 300_000);

  // Revue séparée, bloquant 4 : rien d'installé alors que package.json déclare des dépendances.
  it("fails a candidate whose package.json declares dependencies when nothing was installed", async () => {
    const dir = join(await temporaryDir(), "empty-lock");
    await cp(join(CANDIDATES, "unlocked-dependencies"), dir, { recursive: true });
    await writeFile(join(dir, "package-lock.json"), "{}\n");
    const results = await examine(dir, await temporaryDir());
    expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("failed"));
    expect(results[0]?.findings).toEqual(["dépendances déclarées mais non installées : package.json en déclare 2 (lodash, vitest), aucun paquet installé"]);
  });

  it("keeps the advisory that an osv-scanner.toml of the candidate ignores", async () => {
    const dir = join(CANDIDATES, "ignores-advisories");
    // Témoin : sur le dossier lui-même, l'outil applique le fichier.
    expect(await toolSummary(dir)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(advisories(await examine(dir))).toMatchObject({ critical: 1 });
  }, 300_000);

  it("reads every category of the corpus lock, its malicious package in audit/malicious", async () => {
    const run = await runOsvScanner(context(CORPUS, "", await temporaryDir()), dbDir, join(CORPUS, "package-lock.json"));
    const results = auditResults(readOsvRun(run), {});
    expect(outcomes(results)).toEqual({ malicious: "failed", critical: "failed", high: "failed", moderate: "failed", low: "failed", unknown: "passed" });
    expect(advisories(results)).toEqual({ malicious: 1, critical: 1, high: 15, moderate: 20, low: 1, unknown: 0 });
  }, 120_000);

  // Test différentiel (leçon de #176) : le même lock, l'outil réel. Classés
  // par leur seul score CVSS, les avis lus par la porte donnent le décompte
  // qu'osv-scanner imprime.
  it("counts by CVSS score what osv-scanner prints on the corpus", async () => {
    const run = await runOsvScanner(context(CORPUS, "", await temporaryDir()), dbDir, join(CORPUS, "package-lock.json"));
    const read = readOsvRun(run).advisories;
    const byScore = ["critical", "high", "moderate", "low", "unknown"].map((severity) => read.filter((advisory) => cvssRating(advisory.score ?? "") === severity).length);
    expect([read.length, ...byScore]).toEqual(await toolSummary(CORPUS));
  }, 120_000);

  it("fails a candidate whose package.json declares dependencies without any lock", async () => {
    const results = await examine(join(CANDIDATES, "unlocked-dependencies"), await temporaryDir());
    expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("failed"));
    expect(results[0]?.findings).toEqual(["dépendances non verrouillées : package.json en déclare 2 (lodash, vitest), sans package-lock.json"]);
  });

  it("passes a candidate whose package.json declares no dependency and that has no lock", async () => {
    const results = await examine(join(CANDIDATES, "no-lock"), await temporaryDir());
    expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("passed"));
    expect(results[0]?.findings).toEqual(["aucune dépendance déclarée, pas de package-lock.json"]);
  });

  it("rates a candidate without package.json not evaluable, and says why", async () => {
    const results = await examine(join(CANDIDATES, "no-package"), await temporaryDir());
    expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("not-evaluable"));
    expect(results[0]?.findings).toEqual(["pas de package.json à la racine"]);
  });
});
