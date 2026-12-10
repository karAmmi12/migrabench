// Lancements de la phase D (#239, décisions 1, 3, 4 et 7 de Karim du 10/12 ;
// #293) : l'ordre du kit (`phaseD` de prompts/as-is/campaign.json), la
// commande `gh` de chaque lancement, le contrôle de l'exécution créée, et
// l'heure de démarrage réelle du job qui mesure le candidat, lue sur l'API
// après coup : avec la limite de jobs simultanés, un job peut attendre en
// file après la création de son exécution. Fonctions pures ; le lanceur est
// scripts/launch-phase-d.ts.
import type { KitCampaign } from "../score/kit-campaign.ts";

export type Json = Record<string, unknown>;

export const MEASURES_WORKFLOW = "measures.yml";
// Le job du groupe `reference`, où l'entrée `candidate` remplace le candidat
// de référence : son nom tel que l'API le rend (`measures / ${{ matrix.group }}`).
export const MEASURING_JOB = "measures / reference";
// Espacement des lancements (spec 06, phase D, étape 3).
export const SPACING_MS = 65_000;

export interface Launch {
  // Rang dans l'ordre du kit, de 1 à 15.
  rank: number;
  // « reference 1 », ou « <configuration> run-NN ».
  launch: string;
  // Valeur de l'entrée `candidate` : vide pour une référence.
  candidate: string;
}

// Le candidat de rang k d'une configuration est `runs[k-1]` (score/kit-campaign.ts).
export function launchPlan(kit: KitCampaign, runsByConfiguration: ReadonlyMap<string, readonly string[]>): Launch[] {
  return kit.phaseD.map((entry, index) => {
    const rank = index + 1;
    if ("reference" in entry) return { rank, launch: `reference ${entry.reference}`, candidate: "" };
    const run = runsByConfiguration.get(entry.configuration)?.[entry.rank - 1];
    if (run === undefined) throw new Error(`${entry.configuration} has no run of rank ${entry.rank} in its runs`);
    return { rank, launch: `${entry.configuration} ${run.split("/").at(-1)}`, candidate: `${run}/candidate` };
  });
}

// Arguments de `gh`, passés sans shell.
export function dispatchArgs(candidate: string): string[] {
  return ["workflow", "run", MEASURES_WORKFLOW, "--ref", "main", ...(candidate === "" ? [] : ["-f", `candidate=${candidate}`])];
}

export interface CreatedRun {
  databaseId: number;
  headSha: string;
  createdAt: string;
}

// L'exécution relue après un lancement : un autre commit, ou celle du
// lancement précédent, arrête tout.
export function createdRunProblems(run: CreatedRun, benchCommit: string, previousId: number | undefined): string[] {
  const problems: string[] = [];
  if (run.databaseId === previousId) problems.push(`run ${run.databaseId} is the run of the previous launch: the dispatch created no new run`);
  if (run.headSha !== benchCommit) problems.push(`run ${run.databaseId} is on ${run.headSha}, not on the bench commit ${benchCommit}`);
  return problems;
}

// Démarrage d'une tentative : la création du job `measures / reference` et
// son démarrage réel sur un runner, ou `null` avec la raison quand il n'a
// jamais tourné.
export interface AttemptStart {
  attempt: number;
  jobCreatedAt: string | null;
  startedAt: string | null;
  note?: string;
}

const WAITING = new Set(["queued", "waiting", "pending", "requested"]);

// Une tentative, d'après la réponse de `actions/runs/<id>/attempts/<n>/jobs`.
// Un job a tourné s'il a un runner (`runner_id`) : un job `skipped`, ou
// annulé avant de démarrer, a pourtant un `started_at` (réponses réelles des
// exécutions 48571252443 et 46682101192). « pending » : rien ne se sait
// encore, job en file ou groupes pas encore créés.
export function attemptStart(attempt: number, response: Json): AttemptStart | "pending" {
  const jobs = Array.isArray(response.jobs) ? (response.jobs as Json[]) : [];
  if (typeof response.total_count !== "number" || response.total_count > jobs.length) {
    throw new Error(`attempt ${attempt}: the API counts ${String(response.total_count)} jobs, ${jobs.length} read`);
  }
  const job = jobs.find(({ name }) => name === MEASURING_JOB);
  if (job === undefined) {
    if (jobs.some(({ status }) => status !== "completed")) return "pending";
    return { attempt, jobCreatedAt: null, startedAt: null, note: `no ${MEASURING_JOB} job: the attempt ended before the measure groups` };
  }
  if (WAITING.has(String(job.status))) return "pending";
  const jobCreatedAt = typeof job.created_at === "string" ? job.created_at : null;
  if (typeof job.runner_id !== "number" || typeof job.started_at !== "string") {
    return { attempt, jobCreatedAt, startedAt: null, note: `${MEASURING_JOB} never ran (${String(job.conclusion)})` };
  }
  return { attempt, jobCreatedAt, startedAt: job.started_at };
}

// Les tentatives d'un lancement, à écrire seulement quand tout est connu, et
// que la dernière a démarré : une tentative sans démarrage reste visible.
export function launchStarts(attempts: readonly (AttemptStart | "pending")[]): { ok: true; attempts: AttemptStart[] } | { ok: false; reason: string } {
  const pending = attempts.findIndex((attempt) => attempt === "pending");
  if (pending !== -1) return { ok: false, reason: `attempt ${pending + 1}: the measuring job has not started yet` };
  const known = attempts as AttemptStart[];
  const last = known.at(-1);
  if (last === undefined) return { ok: false, reason: "no attempt" };
  if (last.startedAt === null) return { ok: false, reason: `attempt ${last.attempt}, the last one: ${last.note}` };
  return { ok: true, attempts: known };
}

// Nombre de tentatives d'une exécution (`actions/runs/<id>`) : une relance
// par `gh run rerun` en ajoute une.
export function runAttempts(run: Json): number {
  const attempts = run.run_attempt;
  if (typeof attempts !== "number" || !Number.isInteger(attempts) || attempts < 1) throw new Error(`run ${String(run.id)} gives no run_attempt`);
  return attempts;
}

// Une ligne du journal de lancement, versionné à côté du fichier de campagne
// (décision 7). `attempts` : rempli après coup, une entrée par tentative,
// relances par `gh run rerun` comprises.
export interface JournalEntry extends Launch, CreatedRun {
  attempts: AttemptStart[];
}

export const JOURNAL_FORMAT = "phase-d-launches/2";

export interface Journal {
  format: typeof JOURNAL_FORMAT;
  benchCommit: string;
  // Espacement appliqué entre deux lancements : 65 s hors des tests.
  spacingMs: number;
  launches: JournalEntry[];
}
