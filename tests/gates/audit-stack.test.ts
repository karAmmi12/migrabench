// Porte d'audit sur le vrai osv-scanner 2.7.1 (#137) : l'image épinglée, la
// base figée `osv-npm-2026-12-01` (`npm run osv-db`), sans réseau.
// - le candidat d'essai : 210 paquets, aucun avis, tout passe ;
// - le candidat de référence, sans dépendance : évalué, tout passe ;
// - le corpus : chaque gravité trouvée, et le test différentiel contre le
//   décompte qu'osv-scanner imprime lui-même sur le même lock ;
// - un candidat qui livre un `osv-scanner.toml` pour ignorer des avis : la
//   porte les garde ; le témoin montre que l'outil, lancé sur le dossier,
//   appliquerait ce fichier ;
// - un candidat sans lock : non évaluable.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditGate, cvssRating, OSV_DB, OSV_DB_RAW_KEY, OSV_SCANNER_IMAGE, osvDbDir, prepareAudit, readOsvRun, runOsvScanner } from "../../gates/audit.ts";
import type { GateContext } from "../../gates/context.ts";
import type { GateResult } from "../../gates/result.ts";
import { RUNTIME_IMAGE } from "../../runner/candidate-runtime.ts";
import { containerUser, dockerUser } from "../../runner/container-user.ts";
import { spawnCommand } from "../../shared/process.ts";
import { ROOT } from "../../shared/root.ts";
import { absoluteFixturePath } from "../real-fixtures.ts";

const TRIAL = join(ROOT, "fixtures/trial-candidates/claude-code-20261126/candidate");
const REFERENCE = join(ROOT, "fixtures/reference-candidate");
const CORPUS = absoluteFixturePath("audit-corpus");
const IGNORES = absoluteFixturePath("audit-candidates/ignores-advisories");
const NO_LOCK = absoluteFixturePath("audit-candidates/no-lock");
const UNLOCKED = absoluteFixturePath("audit-candidates/unlocked-dependencies");
const NO_PACKAGE = absoluteFixturePath("audit-candidates/no-package");
const user = containerUser(process.getuid?.(), process.getgid?.());
const temporary: string[] = [];
let dbDir: string;

function context(candidateDir: string, rawDir: string): GateContext {
  return {
    candidateUrl: "http://127.0.0.1:8100",
    candidateDir,
    builtCopyDir: candidateDir,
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

async function examine(candidateDir: string): Promise<GateResult[]> {
  return auditGate.examine(context(candidateDir, await temporaryDir()), dbDir);
}

// Décompte imprimé par osv-scanner sous son tableau, lancé sur `dir` monté
// tel quel : son osv-scanner.toml, s'il en a un, s'applique.
async function toolSummary(dir: string): Promise<number[]> {
  const run = await spawnCommand(
    "docker",
    ["run", "--rm", "--user", dockerUser(user), "--network", "none", "--env", "OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY=/db", "--volume", `${dbDir}:/db:ro`, "--volume", `${dir}:/lock:ro`, OSV_SCANNER_IMAGE, "scan", "source", "--offline", "--all-vulns", "--lockfile", "/lock/package-lock.json"],
    { allowFailure: true },
  );
  const summary = /affected by (\d+) known vulnerabilities \((\d+) Critical, (\d+) High, (\d+) Medium, (\d+) Low, (\d+) Unknown\)/.exec(run.stdout);
  if (summary === null) throw new Error(`No summary in the osv-scanner table (code ${run.code}): ${run.stdout}${run.stderr}`);
  return summary.slice(1).map(Number);
}

// Par gravité : le nom du résultat sans son préfixe `audit/`.
const severityOf = (result: GateResult) => result.name.replace(/^audit\//, "");
const outcomes = (results: GateResult[]) => Object.fromEntries(results.map((result) => [severityOf(result), result.outcome]));
const advisories = (results: GateResult[]) => Object.fromEntries(results.map((result) => [severityOf(result), result.values.advisories]));

beforeAll(async () => {
  dbDir = await prepareAudit(context(TRIAL, await temporaryDir()));
}, 300_000);

afterAll(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("audit gate, on the real osv-scanner without network", () => {
  it("uses the frozen database from npm run osv-db", () => {
    expect(dbDir).toBe(osvDbDir());
  });

  it("passes the trial candidate: 210 packages, no advisory, the database cited by its digest", async () => {
    const results = await examine(TRIAL);
    expect(results.map((result) => result.name)).toEqual(["audit/malicious", "audit/critical", "audit/high", "audit/moderate", "audit/low", "audit/unknown"]);
    expect(outcomes(results)).toEqual({ malicious: "passed", critical: "passed", high: "passed", moderate: "passed", low: "passed", unknown: "passed" });
    expect(results[0]?.examined).toBe(1);
    expect(results[0]?.values).toEqual({ packages: 210, advisories: 0, affectedPackages: 0, prodOnly: 0 });
    expect(Object.keys(results[0]?.raw ?? {})).toEqual(["gates/audit/run.json", OSV_DB_RAW_KEY]);
    expect(results[0]?.raw[OSV_DB_RAW_KEY]).toBe(`sha256:${OSV_DB.sha256}`);
  }, 120_000);

  it("evaluates the reference candidate, whose lock has no dependency, and passes it", async () => {
    const results = await examine(REFERENCE);
    expect(outcomes(results)).toEqual({ malicious: "passed", critical: "passed", high: "passed", moderate: "passed", low: "passed", unknown: "passed" });
    expect(results[0]).toMatchObject({ examined: 1, values: { packages: 0 } });
  }, 120_000);

  it("finds each severity of the corpus, and its malicious package in audit/malicious, not in audit/unknown", async () => {
    const results = await examine(CORPUS);
    expect(outcomes(results)).toEqual({ malicious: "failed", critical: "failed", high: "failed", moderate: "failed", low: "failed", unknown: "passed" });
    expect(advisories(results)).toEqual({ malicious: 1, critical: 1, high: 15, moderate: 20, low: 1, unknown: 0 });
  }, 120_000);

  // Test différentiel (leçon de #176) : le même lock, l'outil réel. Classés
  // par leur seul score CVSS, les avis lus par la porte donnent le décompte
  // qu'osv-scanner imprime.
  it("counts by CVSS score what osv-scanner prints on the corpus", async () => {
    const run = await runOsvScanner(context(CORPUS, await temporaryDir()), dbDir, join(CORPUS, "package-lock.json"));
    const read = readOsvRun(run).advisories;
    const byScore = ["critical", "high", "moderate", "low", "unknown"].map((severity) => read.filter((advisory) => cvssRating(advisory.score ?? "") === severity).length);
    expect([read.length, ...byScore]).toEqual(await toolSummary(CORPUS));
  }, 120_000);

  it("keeps the advisories that an osv-scanner.toml of the candidate ignores", async () => {
    // Témoin : sur le dossier lui-même, l'outil applique le fichier.
    expect(await toolSummary(IGNORES)).toEqual([36, 0, 16, 19, 1, 0]);
    const results = await examine(IGNORES);
    expect(advisories(results)).toEqual({ malicious: 1, critical: 1, high: 15, moderate: 20, low: 1, unknown: 0 });
  }, 120_000);

  // Décision de Karim du 01/12 : ne pas livrer son lock n'échappe pas à l'audit.
  it("fails a candidate whose package.json declares dependencies without a lock", async () => {
    const results = await examine(UNLOCKED);
    expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("failed"));
    expect(results[0]?.findings).toEqual(["dépendances non verrouillées : package.json en déclare 2 (lodash, vitest), sans package-lock.json"]);
  });

  it("passes a candidate whose package.json declares no dependency and that has no lock", async () => {
    const results = await examine(NO_LOCK);
    expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("passed"));
    expect(results[0]?.findings).toEqual(["aucune dépendance déclarée, pas de package-lock.json"]);
  });

  it("rates a candidate without package.json not evaluable, and says why", async () => {
    const results = await examine(NO_PACKAGE);
    expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("not-evaluable"));
    expect(results[0]?.findings).toEqual(["pas de package.json à la racine"]);
  });
});
