// Provenance d'une campagne `campaign/2` (#249 ; revue de conception validée
// par Karim le 04/12, avec sa correction sur l'expiration). Sur la PR qui
// versionne le fichier de campagne, la CI relève par l'API GitHub toutes les
// exécutions d'étalonnage depuis le gel, et exige que le relevé versionné à
// côté du fichier :
// - vienne d'une exécution de ce workflow, dont l'artefact a les mêmes octets ;
// - dise ce que l'API dit encore, et qu'aucune tentative d'étalonnage ne
//   l'ait suivi.
// La règle (liste, suite des numéros, tentative retenue) est celle de
// score/calibration-runs.ts, qui la rejoue hors ligne sur le relevé : GitHub
// efface les exécutions après 90 jours.
//
// Une PR qui ajoute un résultat sous results/calibration/ le confronte aussi à
// l'artefact de son exécution (D5).
//
// Tout écart de l'API (injoignable, réponse incomplète) fait échouer le
// contrôle, jamais un succès.
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { type ApiAttempt, type ApiRun, anchorRun, CALIBRATION_WORKFLOW, calibrationAttempts, calibrationRunsPath, type CalibrationSnapshot, SNAPSHOT_FORMAT, SNAPSHOT_SUFFIX } from "../score/calibration-runs.ts";
import { type GithubApi, ProvenanceUnavailable } from "./counted-provenance.ts";

export const PRODUCER_WORKFLOW = ".github/workflows/campaign-provenance.yml";
export const CAMPAIGNS = "results/campaigns/";
export const CALIBRATIONS = "results/calibration/";
export const producerArtifact = (attempt: number) => `calibration-runs-${attempt}`;

// Les fichiers d'un artefact, par leur nom ; absent s'il ne se télécharge pas.
export type Download = (runId: string, artifact: string) => Promise<Map<string, string> | undefined>;

type Json = Record<string, any>;

async function required(api: GithubApi, path: string): Promise<Json> {
  const response = await api.get(path);
  if (!response.found) throw new ProvenanceUnavailable(`${path} does not exist`);
  return response.body as Json;
}

const actions = (repository: string) => `repos/${repository}/actions`;
const PER_PAGE = 100;

// Toutes les exécutions du workflow d'étalonnage, sans filtre (A4 : une liste
// filtrée est plafonnée, et sa lecture après une suppression se contredit).
export async function listRuns(api: GithubApi, repository: string): Promise<Json[]> {
  const byId = new Map<number, Json>();
  let total = 0;
  for (let page = 1; ; page++) {
    const body = await required(api, `${actions(repository)}/workflows/calibration.yml/runs?per_page=${PER_PAGE}&page=${page}`);
    total = body["total_count"] as number;
    const runs = body["workflow_runs"] as Json[];
    if (!Array.isArray(runs) || typeof total !== "number") throw new ProvenanceUnavailable(`The list of runs of ${CALIBRATION_WORKFLOW} has no total_count or workflow_runs`);
    for (const run of runs) byId.set(run["id"] as number, run);
    if (runs.length === 0 || byId.size >= total) break;
  }
  if (byId.size !== total) throw new ProvenanceUnavailable(`The list of runs of ${CALIBRATION_WORKFLOW} gives ${byId.size} runs, where total_count is ${total}`);
  return [...byId.values()];
}

async function attemptOf(api: GithubApi, repository: string, run: Json, number: number): Promise<ApiAttempt> {
  const base = `${actions(repository)}/runs/${run["id"]}/attempts/${number}`;
  // La liste rend la dernière tentative : seule, elle dit tout.
  const attempt = run["run_attempt"] === 1 ? run : await required(api, base);
  const body = await required(api, `${base}/jobs?per_page=${PER_PAGE}`);
  const jobs = body["jobs"] as Json[];
  if (!Array.isArray(jobs) || jobs.length !== body["total_count"]) throw new ProvenanceUnavailable(`The jobs of attempt ${number} of run ${run["id"]} are not whole: ${jobs?.length} jobs, total_count ${body["total_count"]}`);
  return {
    run_attempt: number,
    status: attempt["status"],
    conclusion: attempt["conclusion"],
    run_started_at: attempt["run_started_at"],
    jobs: jobs.map((job) => ({ name: job["name"] as string, status: job["status"] as string, conclusion: job["conclusion"] as string | null })).toSorted((a, b) => a.name.localeCompare(b.name)),
  };
}

// Le relevé : les exécutions depuis l'ancre, et les plus anciennes relancées
// après le gel, avec chaque tentative et ses jobs. Refusé s'il ne passe pas la
// règle (suite des numéros, exécution en cours).
export async function collectSnapshot(api: GithubApi, repository: string, frozenAt: string, producedBy: CalibrationSnapshot["producedBy"], takenAt: string): Promise<CalibrationSnapshot> {
  const listed = await listRuns(api, repository);
  const anchor = anchorRun(listed as unknown as ApiRun[], frozenAt).run_number;
  const runs: ApiRun[] = [];
  for (const run of listed.toSorted((a, b) => a["run_number"] - b["run_number"])) {
    if (run["run_number"] < anchor && run["run_attempt"] === 1) continue;
    const attempts: ApiAttempt[] = [];
    for (let number = 1; number <= (run["run_attempt"] as number); number++) attempts.push(await attemptOf(api, repository, run, number));
    if (run["run_number"] < anchor && !attempts.some(({ run_started_at }) => Date.parse(run_started_at) > Date.parse(frozenAt))) continue;
    runs.push({
      id: run["id"],
      run_number: run["run_number"],
      run_attempt: run["run_attempt"],
      path: run["path"],
      event: run["event"],
      head_branch: run["head_branch"],
      head_sha: run["head_sha"],
      status: run["status"],
      conclusion: run["conclusion"],
      created_at: run["created_at"],
      attempts,
    });
  }
  const snapshot: CalibrationSnapshot = { format: SNAPSHOT_FORMAT, takenAt, repository, producedBy, runs };
  calibrationAttempts(snapshot, frozenAt);
  return snapshot;
}

// La PR qui versionne la campagne a lancé calibration.yml : on attend que son
// exécution soit listée et que tout soit fini. Elle suit toute exécution
// effacée avant elle, dont le numéro manque alors (C1).
export async function awaitHeadRun(api: GithubApi, repository: string, headSha: string, { tries = 40, pause = () => new Promise<void>((done) => setTimeout(done, 15_000)) } = {}): Promise<void> {
  for (let attempt = 1; attempt <= tries; attempt++) {
    const body = await required(api, `${actions(repository)}/workflows/calibration.yml/runs?per_page=${PER_PAGE}&page=1`);
    const runs = body["workflow_runs"] as Json[];
    if (runs.some((run) => run["head_sha"] === headSha && run["event"] === "pull_request") && runs.every((run) => run["status"] === "completed")) return;
    if (attempt < tries) await pause();
  }
  throw new ProvenanceUnavailable(`The run of ${CALIBRATION_WORKFLOW} on ${headSha} is not listed, or a run is not completed`);
}

// Écarts entre le relevé versionné et celui que l'API rend maintenant ; vide
// s'ils s'accordent. Des exécutions plus récentes sont admises si elles
// n'étalonnent rien.
export function snapshotDifferences(versioned: CalibrationSnapshot, fresh: CalibrationSnapshot, frozenAt: string): string[] {
  const problems: string[] = [];
  if (versioned.repository !== fresh.repository) problems.push(`the snapshot is of ${versioned.repository}, not ${fresh.repository}`);
  const last = Math.max(...versioned.runs.map(({ run_number }) => run_number));
  const now = new Map(fresh.runs.map((run) => [run.id, run]));
  for (const run of versioned.runs) {
    const current = now.get(run.id);
    if (current === undefined) problems.push(`run ${run.id} (number ${run.run_number}) is in the snapshot, and the API no longer lists it`);
    else if (!isDeepStrictEqual(current, run)) problems.push(`run ${run.id} (number ${run.run_number}) is not the one the API gives now`);
  }
  const known = new Set(versioned.runs.map(({ id }) => id));
  for (const run of fresh.runs) if (!known.has(run.id) && run.run_number <= last) problems.push(`run ${run.id} (number ${run.run_number}) is left out of the snapshot`);
  for (const { runId, attempt, runNumber } of calibrationAttempts(fresh, frozenAt)) {
    if (runNumber > last) problems.push(`run ${runId} attempt ${attempt} calibrated after the snapshot: version a new one`);
  }
  return problems;
}

// Une exécution de la CI et un fichier de son artefact, aux mêmes octets.
async function artifactProblems(api: GithubApi, download: Download, repository: string, runId: string, artifact: string, name: string, text: string): Promise<string[]> {
  const response = await api.get(`${actions(repository)}/runs/${runId}/artifacts?per_page=${PER_PAGE}`);
  const found = response.found ? ((response.body as Json)["artifacts"] as Json[]).find((entry) => entry["name"] === artifact) : undefined;
  if (found === undefined) return [`artifact ${artifact} of run ${runId} does not exist`];
  if (found["expired"] !== false) return [`artifact ${artifact} of run ${runId} is expired: the file cannot be checked`];
  const content = (await download(runId, artifact))?.get(name);
  if (content === undefined) return [`artifact ${artifact} of run ${runId} has no file ${name}`];
  return content === text ? [] : [`${name} differs from the one of artifact ${artifact} of run ${runId}`];
}

async function runProblems(api: GithubApi, repository: string, runId: string, attempt: number, expected: Record<string, string>): Promise<string[]> {
  const response = await api.get(`${actions(repository)}/runs/${runId}/attempts/${attempt}`);
  if (!response.found) return [`run ${runId} (attempt ${attempt}) does not exist in ${repository}`];
  const run = response.body as Json;
  const actual: Record<string, unknown> = { ...run, "repository.full_name": run["repository"]?.full_name };
  return Object.entries(expected).flatMap(([field, value]) => (actual[field] === value ? [] : [`run ${runId}: ${field} is ${JSON.stringify(actual[field])}, expected ${JSON.stringify(value)}`]));
}

// Le relevé versionné vient-il bien de l'exécution qu'il cite ?
export async function producerProblems(api: GithubApi, download: Download, repository: string, name: string, text: string, { producedBy }: CalibrationSnapshot): Promise<string[]> {
  const run = await runProblems(api, repository, producedBy.runId, producedBy.attempt, { "repository.full_name": repository, path: PRODUCER_WORKFLOW, event: "pull_request" });
  return run.length > 0 ? run : artifactProblems(api, download, repository, producedBy.runId, producerArtifact(producedBy.attempt), name, text);
}

// Un résultat d'étalonnage versionné est le fichier de l'artefact de son
// exécution (D5).
export async function calibrationResultProblems(api: GithubApi, download: Download, repository: string, file: string, text: string): Promise<string[]> {
  const environment = (JSON.parse(text) as Json)["environment"] as Json | undefined;
  const ciRun = environment?.["ciRun"] as { runId?: unknown; attempt?: unknown } | undefined;
  if (typeof ciRun?.runId !== "string" || typeof ciRun.attempt !== "number") return [`${file} cites no CI run`];
  const run = await runProblems(api, repository, ciRun.runId, ciRun.attempt, { "repository.full_name": repository, path: CALIBRATION_WORKFLOW, head_sha: String(environment?.["benchCommit"]) });
  return run.length > 0 ? run : artifactProblems(api, download, repository, ciRun.runId, `calibration-${ciRun.attempt}`, file.split("/").at(-1) as string, text);
}

// Les fichiers qu'une PR change sous ces chemins, quel que soit le statut (un
// fichier changé en lien symbolique compris), sans détection de renommage ;
// `-z` : un nom n'est jamais mis entre guillemets.
export function changedPaths(root: string, base: string, head: string, paths: readonly string[]): string[] {
  return execFileSync("git", ["-C", root, "diff", "-z", "--name-only", "--no-renames", `${base}..${head}`, "--", ...paths], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);
}

// Les champs d'un fichier de campagne que seule l'API peut confirmer.
// `secondFreeze` : l'ancre de l'étalonnage d'une campagne avec G2 (#310).
const CHECKED_FIELDS = ["format", "benchCommit", "criteriaFreeze", "secondFreeze", "calibration", "calibrationRuns", "abandoned"] as const;

// Les campagnes `campaign/2` qu'une PR doit confronter à l'API : celles qu'elle
// ajoute, dont elle change un de ces champs, ou le relevé. Les autres
// changements se jugent sur le relevé déjà vérifié.
export function campaignsToCheck(changed: readonly string[], campaigns: readonly string[], head: (path: string) => Record<string, any>, base: (path: string) => Record<string, any> | undefined): string[] {
  const files = new Set(changed);
  const cited = new Set<string>();
  const found = campaigns.filter((path) => {
    const current = head(path);
    if (current["format"] !== "campaign/2") return false;
    const snapshot = current["calibrationRuns"]?.snapshot?.file ?? calibrationRunsPath(path);
    cited.add(snapshot);
    if (files.has(snapshot)) return true;
    if (!files.has(path)) return false;
    const before = base(path);
    return before === undefined || CHECKED_FIELDS.some((field) => !isDeepStrictEqual(current[field], before[field]));
  });
  const orphans = changed.filter((path) => path.startsWith(CAMPAIGNS) && path.endsWith(SNAPSHOT_SUFFIX) && !cited.has(path));
  if (orphans.length > 0) throw new Error(`Calibration runs snapshots cited by no campaign: ${orphans.join(", ")}`);
  return found;
}
