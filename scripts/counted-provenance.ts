// Provenance d'une mesure comptée (#97). Une mesure versionnée sous
// results/counted/ cite l'exécution de CI qui l'a produite
// (`environment.ciRun`). Deux contrôles :
// - hors ligne, à chaque test : la mesure cite une exécution (`ciRunProblems`) ;
// - en ligne, une seule fois, quand une PR ajoute ou modifie un dossier de
//   mesure (`checkCountedProvenance`, lancé par check-counted-provenance.ts) :
//   l'API GitHub confirme que l'exécution existe, dans ce dépôt, sur le commit
//   du banc de la mesure, et que son job de mesure a réussi.
// Pas d'empreinte d'artefact : l'artefact contient measure.json, et il expire
// (7 jours) alors que la mesure reste versionnée. Les exécutions de plus de
// 90 jours ne sont pas relues : l'API n'est interrogée qu'à l'ajout.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CiRun as MeasureCiRun } from "../oracle/ci-run.ts";
import { ciRunSuffix } from "../runner/measure-id.ts";

const execFileAsync = promisify(execFile);

// Workflow et job d'où vient une mesure comptée (.github/workflows/measures.yml).
// Le job `measures` rassemble les groupes : il réussit seulement si chacun a
// réussi (avant #163, c'était le seul job).
export const COUNTED_WORKFLOW_PATH = ".github/workflows/measures.yml";
export const COUNTED_JOB = "measures";
export const COUNTED_DIR = "results/counted";

type Json = Record<string, unknown>;

// `environment.ciRun` d'une mesure (oracle/ci-run.ts) : l'exécution de CI citée.
export type CiRun = { runId: string; attempt: number };

// Champ `key` d'un objet JSON, ou un objet vide : évite les casts imbriqués.
function child(value: unknown, key: string): Json {
  const found = ((value ?? {}) as Json)[key];
  return typeof found === "object" && found !== null ? (found as Json) : {};
}

// Réponse de l'API : trouvée, ou « n'existe pas » (404). Toute autre cause
// (réseau, jeton, limite, 5xx) lève ProvenanceUnavailable.
export type ApiResponse = { found: true; body: unknown } | { found: false };
export interface GithubApi {
  get(path: string): Promise<ApiResponse>;
}

// La vérification n'a pas pu avoir lieu : le contrôle échoue (jamais de mesure
// validée sans vérification).
export class ProvenanceUnavailable extends Error {
  override readonly name = "ProvenanceUnavailable";
}

export interface RunEvidence {
  repository: string;
  measureId: string;
  benchCommit: string;
  ciRun: CiRun;
  // Réponses de l'API : une tentative d'exécution, et les jobs de cette tentative.
  run: unknown;
  jobs: unknown;
}

// Manquements de l'exécution citée, vide si elle prouve la provenance.
export function checkRunProvenance({ repository, measureId, benchCommit, ciRun, run, jobs }: RunEvidence): string[] {
  const problems: string[] = [];
  const record = (run ?? {}) as Json;
  const require = (field: string, actual: unknown, expected: unknown) => {
    if (actual !== expected) problems.push(`run.${field} is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  };
  require("repository.full_name", child(record, "repository").full_name, repository);
  require("path", record.path, COUNTED_WORKFLOW_PATH);
  require("event", record.event, "workflow_dispatch");
  require("head_branch", record.head_branch, "main");
  require("head_sha", record.head_sha, benchCommit);
  require("status", record.status, "completed");
  if (typeof record.run_attempt !== "number" || record.run_attempt < ciRun.attempt) {
    problems.push(`run.run_attempt is ${JSON.stringify(record.run_attempt)}, the measure cites attempt ${ciRun.attempt}`);
  }

  // La mesure a tourné pendant l'exécution (created_at : la création de
  // l'exécution, qu'une relance ne change pas).
  const measuredAt = measureTime(measureId);
  if (measuredAt === undefined) problems.push(`measureId ${JSON.stringify(measureId)} does not start with a timestamp`);
  else {
    const created = Date.parse(String(record.created_at));
    const updated = Date.parse(String(record.updated_at));
    if (!(created <= measuredAt)) problems.push(`run.created_at is ${JSON.stringify(record.created_at)}, after the measure (${measureId})`);
    if (!(measuredAt <= updated)) problems.push(`run.updated_at is ${JSON.stringify(record.updated_at)}, before the measure (${measureId})`);
  }

  const list = ((jobs ?? {}) as Json).jobs;
  const job = Array.isArray(list) ? (list as Json[]).find((candidate) => candidate.name === COUNTED_JOB) : undefined;
  if (job === undefined) problems.push(`no job named ${COUNTED_JOB} in the run: its result cannot be checked`);
  else if (job.conclusion !== "success") problems.push(`job ${COUNTED_JOB} concluded ${JSON.stringify(job.conclusion)}, expected "success"`);
  return problems;
}

// `20261125T133422Z-52303ae-reference-candidate` → instant du début de la mesure.
function measureTime(measureId: string): number | undefined {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z-/.exec(measureId);
  if (match === null) return undefined;
  const [, y, mo, d, h, mi, s] = match;
  return Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
}

// Contrôle hors ligne : la mesure cite une exécution de CI (une mesure faite en
// local n'en cite pas, `--counted` y est refusé).
export function ciRunProblems(measure: unknown): string[] {
  const ciRun = child(child(measure, "environment"), "ciRun") as Partial<Json>;
  if (Object.keys(ciRun).length === 0) return ["environment.ciRun is missing: a counted measure comes from a CI run"];
  const problems: string[] = [];
  if (typeof ciRun.runId !== "string" || !/^\d+$/.test(ciRun.runId)) problems.push(`environment.ciRun.runId is ${JSON.stringify(ciRun.runId)}, not a run identifier`);
  if (!Number.isInteger(ciRun.attempt) || (ciRun.attempt as number) < 1) problems.push(`environment.ciRun.attempt is ${JSON.stringify(ciRun.attempt)}, not an attempt number`);
  return problems;
}

// Contrôle hors ligne : `measureId` est le nom du dossier (le banc nomme le
// dossier d'une mesure par son identifiant), pas celui d'une autre mesure
// copiée. S'il se termine par une exécution de CI (#217, les mesures d'avant
// n'en citent pas), c'est celle de `environment.ciRun`.
export function measureIdProblems(measure: unknown, directory: string): string[] {
  const { measureId } = (measure ?? {}) as Json;
  if (measureId !== directory) return [`measureId is ${JSON.stringify(measureId)}, expected the directory name ${JSON.stringify(directory)}`];
  const suffix = /-ci\d+\.\d+-\d+$/.exec(directory)?.[0];
  if (suffix === undefined) return [];
  const expected = ciRunSuffix(child(child(measure, "environment"), "ciRun") as unknown as MeasureCiRun);
  return suffix === expected ? [] : [`measureId ends with ${JSON.stringify(suffix)}, where environment.ciRun gives ${JSON.stringify(expected)}`];
}

// Dossiers de results/counted/ touchés par une liste de fichiers (sortie de
// `git diff --name-only`), un nom par dossier, dans l'ordre.
export function countedDirectoriesIn(files: readonly string[]): string[] {
  const names = new Set<string>();
  for (const file of files) {
    const match = new RegExp(`^${COUNTED_DIR}/([^/]+)/`).exec(file);
    if (match !== null) names.add(match[1]!);
  }
  return [...names];
}

export interface CountedProvenanceInput {
  directories: readonly string[];
  // measure.json d'un dossier, ou undefined s'il n'existe pas.
  readMeasure: (directory: string) => unknown;
  api: GithubApi;
  // owner/repo, ou undefined s'il est inconnu (la vérification est alors impossible).
  repository: string | undefined;
}

// Manquements de chaque dossier : « <dossier>/measure.json: provenance: … ».
// Lève ProvenanceUnavailable si l'API ne répond pas, jamais un succès.
export async function checkCountedProvenance({ directories, readMeasure, api, repository }: CountedProvenanceInput): Promise<string[]> {
  if (directories.length > 0 && repository === undefined) throw new ProvenanceUnavailable("the repository is unknown (GITHUB_REPOSITORY is not set)");
  const problems: string[] = [];
  for (const directory of directories) {
    const where = `${COUNTED_DIR}/${directory}/measure.json: provenance`;
    const measure = readMeasure(directory) as Json | undefined;
    if (measure === undefined) {
      problems.push(`${where}: measure.json is missing, the run cannot be checked`);
      continue;
    }
    const offline = [...ciRunProblems(measure), ...measureIdProblems(measure, directory)];
    if (offline.length > 0) {
      problems.push(...offline.map((problem) => `${where}: ${problem}`));
      continue;
    }
    const environment = measure.environment as Json;
    const ciRun = environment.ciRun as CiRun;
    const base = `repos/${repository}/actions/runs/${ciRun.runId}/attempts/${ciRun.attempt}`;
    const run = await api.get(base);
    if (!run.found) {
      problems.push(`${where}: run ${ciRun.runId} does not exist (attempt ${ciRun.attempt}) in ${repository}`);
      continue;
    }
    const jobs = await api.get(`${base}/jobs?per_page=100`);
    if (!jobs.found) {
      problems.push(`${where}: jobs of run ${ciRun.runId} do not exist (attempt ${ciRun.attempt})`);
      continue;
    }
    const runProblems = checkRunProvenance({
      repository: repository!,
      measureId: String(measure.measureId),
      benchCommit: String(environment.benchCommit),
      ciRun,
      run: run.body,
      jobs: jobs.body,
    });
    problems.push(...runProblems.map((problem) => `${where}: ${problem}`));
  }
  return problems;
}

// `gh api` sort en erreur sur toute réponse non 2xx ; seule « HTTP 404 » dit
// que l'objet n'existe pas, le reste (401, 403, 5xx, réseau) rend la
// vérification impossible.
export function isNotFound(stderr: string): boolean {
  return /\(HTTP 404\)/.test(stderr);
}

// L'API GitHub lue avec gh (GH_TOKEN en CI), comme scripts/github-history.ts.
export const ghApi: GithubApi = {
  async get(path) {
    try {
      const { stdout } = await execFileAsync("gh", ["api", path], { maxBuffer: 64 * 1024 * 1024 });
      return { found: true, body: JSON.parse(stdout) };
    } catch (error) {
      const stderr = String((error as { stderr?: unknown }).stderr ?? "");
      if (isNotFound(stderr)) return { found: false };
      throw new ProvenanceUnavailable(`gh api ${path}: ${stderr.trim() || (error as Error).message}`);
    }
  },
};
