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

export interface JobStart {
  // Création du job : la fin de l'attente de `changes`, le début de la file.
  jobCreatedAt: string;
  // Démarrage réel du job sur un runner.
  startedAt: string;
}

// `started_at` n'a de sens qu'une fois le job parti : un job en file (ou
// absent) ne donne rien. Réponse de `actions/runs/<id>/attempts/<n>/jobs`.
export function referenceJobStart(response: Json): JobStart | undefined {
  const jobs = Array.isArray(response.jobs) ? (response.jobs as Json[]) : [];
  const job = jobs.find(({ name }) => name === MEASURING_JOB);
  if (job === undefined || (job.status !== "in_progress" && job.status !== "completed")) return undefined;
  const { created_at: jobCreatedAt, started_at: startedAt } = job;
  if (typeof jobCreatedAt !== "string" || typeof startedAt !== "string") return undefined;
  return { jobCreatedAt, startedAt };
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
  attempts: ({ attempt: number } & JobStart)[];
}

export interface Journal {
  format: "phase-d-launches/1";
  benchCommit: string;
  launches: JournalEntry[];
}
