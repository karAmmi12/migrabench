// Lancements d'une campagne (#239, décisions 1, 3, 4 et 7 de Karim du 10/12 ;
// #293 ; #317) : l'ordre du kit (`phaseD` de son campaign.json), la
// commande `gh` de chaque lancement, le contrôle de l'exécution créée, et
// l'heure de démarrage réelle du job qui mesure le candidat, lue sur l'API
// après coup : avec la limite de jobs simultanés, un job peut attendre en
// file après la création de son exécution. Fonctions pures ; le lanceur est
// scripts/launch-phase-d.ts.
import { WITH_FRAMING } from "../score/configuration.ts";
import { FRAMING_KIT_CAMPAIGN_FORMAT, type KitCampaign } from "../score/kit-campaign.ts";

export type Json = Record<string, unknown>;

export const MEASURES_WORKFLOW = "measures.yml";
// Le job du groupe `reference`, où l'entrée `candidate` remplace le candidat
// de référence : son nom tel que l'API le rend (`measures / ${{ matrix.group }}`).
export const MEASURING_JOB = "measures / reference";
// Espacement des lancements (spec 06, phase D, étape 3).
export const SPACING_MS = 65_000;

export interface Launch {
  // Rang dans l'ordre du kit, à partir de 1.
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

// La campagne du cadrage (spec 07, « Mesure », point 3) : 25 lancements de
// quatre configurations, une référence en tête, puis une après chaque groupe
// de cinq candidats.
const FRAMING_LAUNCHES = 25;
const FRAMING_CONFIGURATIONS = 4;
const FRAMING_REFERENCE_RANKS = [1, 7, 13, 19, 25];

// Ordre incomplet (#317, revue de conception, A2) : la forme du kit
// (score/kit-campaign.ts) laisse passer un ordre où une configuration entière
// manque. Les configurations de l'ordre sont celles du dépôt : toutes pour le
// kit de cadrage, celles sans cadrage pour l'AS-IS. L'ordre exact du tableau
// de la spec est contrôlé au second gel (#316). `null` : complet.
export function kitOrderProblem(kit: KitCampaign, versioned: readonly { id: string; framing: string }[]): string | null {
  const framed = kit.format === FRAMING_KIT_CAMPAIGN_FORMAT;
  const expected = versioned.filter(({ framing }) => framed || framing !== WITH_FRAMING).map(({ id }) => id);
  const launched = new Set(kit.phaseD.flatMap((entry) => ("reference" in entry ? [] : [entry.configuration])));
  const unknown = [...launched].filter((id) => !expected.includes(id));
  if (unknown.length > 0) return `the order launches ${unknown.join(", ")}, which is not a configuration of this campaign`;
  const missing = expected.filter((id) => !launched.has(id));
  if (missing.length > 0) return `the order has no launch of ${missing.join(", ")}`;
  if (!framed) return null;
  if (kit.phaseD.length !== FRAMING_LAUNCHES || launched.size !== FRAMING_CONFIGURATIONS) return `the order has ${kit.phaseD.length} launches of ${launched.size} configurations, where the framing campaign has ${FRAMING_LAUNCHES} of ${FRAMING_CONFIGURATIONS}`;
  const references = kit.phaseD.flatMap((entry, index) => ("reference" in entry ? [index + 1] : []));
  if (references.join() !== FRAMING_REFERENCE_RANKS.join()) return `the references are at ranks ${references.join(", ")}, where the framing campaign has them at ${FRAMING_REFERENCE_RANKS.join(", ")}`;
  return null;
}

// Arguments de `gh`, passés sans shell.
export function dispatchArgs(candidate: string, branch = "main"): string[] {
  return ["workflow", "run", MEASURES_WORKFLOW, "--ref", branch, ...(candidate === "" ? [] : ["-f", `candidate=${candidate}`])];
}

export interface CreatedRun {
  databaseId: number;
  headSha: string;
  createdAt: string;
}

// L'exécution relue après un lancement : un autre commit, ou une exécution
// qui n'est pas plus récente que la dernière connue (`lastId` : celle du
// lancement précédent, ou `beforeRunId` au rang 1), arrête tout.
export function createdRunProblems(run: CreatedRun, benchCommit: string, lastId: number | null): string[] {
  const problems: string[] = [];
  if (lastId !== null && run.databaseId <= lastId) problems.push(`run ${run.databaseId} is not newer than run ${lastId}, the last one known: the dispatch created no new run`);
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
// encore, job en file, aucun job créé, ou groupes pas encore créés après un
// `changes` réussi (#297, point 3). Sans job de mesure, la tentative s'est
// arrêtée avant les groupes seulement si tout est terminé et qu'un job n'a
// pas réussi (`changes` en échec ou annulé, groupes `skipped`).
//
// Un job repris d'une tentative précédente (`gh run rerun --failed`, #297,
// point 1) porte la création de la nouvelle tentative et le démarrage de
// l'ancienne : son `started_at` précède son `created_at` (tentative 2 de
// l'exécution 48598397416). Il s'écrit alors avec la création et le
// démarrage de la tentative où il a tourné, la première d'`earlier` qui a
// démarré à la même heure : jamais une attente négative.
export function attemptStart(attempt: number, response: Json, earlier: readonly AttemptStart[] = []): AttemptStart | "pending" {
  const jobs = Array.isArray(response.jobs) ? (response.jobs as Json[]) : [];
  if (typeof response.total_count !== "number" || response.total_count > jobs.length) {
    throw new Error(`attempt ${attempt}: the API counts ${String(response.total_count)} jobs, ${jobs.length} read`);
  }
  const job = jobs.find(({ name }) => name === MEASURING_JOB);
  if (job === undefined) {
    const ended = jobs.length > 0 && jobs.every(({ status }) => status === "completed") && jobs.some(({ conclusion }) => conclusion !== "success");
    if (!ended) return "pending";
    return { attempt, jobCreatedAt: null, startedAt: null, note: `no ${MEASURING_JOB} job: the attempt ended before the measure groups` };
  }
  if (WAITING.has(String(job.status))) return "pending";
  const jobCreatedAt = typeof job.created_at === "string" ? job.created_at : null;
  if (typeof job.runner_id !== "number" || typeof job.started_at !== "string") {
    return { attempt, jobCreatedAt, startedAt: null, note: `${MEASURING_JOB} never ran (${String(job.conclusion)})` };
  }
  const startedAt = job.started_at;
  // Une tentative suivante démarre toujours plus tard : le même démarrage
  // qu'une tentative précédente est celui d'un job repris, même sans `created_at`.
  const ran = earlier.find((known) => known.attempt < attempt && known.startedAt !== null && Date.parse(known.startedAt) === Date.parse(startedAt));
  if (ran !== undefined) return { attempt, jobCreatedAt: ran.jobCreatedAt, startedAt: ran.startedAt, note: `job taken over from attempt ${ran.attempt}` };
  if (jobCreatedAt !== null && Date.parse(startedAt) < Date.parse(jobCreatedAt)) {
    return { attempt, jobCreatedAt, startedAt: null, note: `${MEASURING_JOB} started at ${startedAt}, before it was created, and no earlier attempt started then` };
  }
  return { attempt, jobCreatedAt, startedAt };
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

export interface StartOutOfOrder {
  rank: number;
  startedAt: string;
  previousRank: number;
  previousStartedAt: string;
}

// Lancements dont la mesure n'a pas démarré après celle du rang précédent
// (#317, A5) : file d'attente, ou relance tardive. Comme le rapport, lit la
// dernière tentative, celle qui a mesuré. Un fait relevé, jamais un refus.
export function startsOutOfOrder(launches: readonly JournalEntry[]): StartOutOfOrder[] {
  const started = launches.flatMap(({ rank, attempts }) => {
    const startedAt = attempts.at(-1)?.startedAt;
    return typeof startedAt === "string" ? [{ rank, startedAt }] : [];
  });
  return started.slice(1).flatMap(({ rank, startedAt }, index) => {
    const previous = started[index]!;
    return Date.parse(startedAt) > Date.parse(previous.startedAt) ? [] : [{ rank, startedAt, previousRank: previous.rank, previousStartedAt: previous.startedAt }];
  });
}

// Journal lu par `starts` (#297, point 2) : jamais vide, jamais plus long
// que le kit (`expected` lancements) ; complet, sauf avec `--partial`.
// `null` : à lire ; sinon, la raison du refus.
export function startsRefusal(launches: number, expected: number, partial: boolean): string | null {
  if (launches === 0) return "the journal holds no launch";
  if (launches > expected) return `the journal holds ${launches} launches, more than the ${expected} of the kit`;
  if (launches < expected && !partial) return `the journal holds ${launches} launch${launches === 1 ? "" : "es"} of the ${expected} of the kit. To read the starts of a partial journal: node scripts/launch-phase-d.ts starts --partial <journal.json>`;
  return null;
}

// Nombre de tentatives d'une exécution (`actions/runs/<id>`) : une relance
// par `gh run rerun` en ajoute une.
export function runAttempts(run: Json): number {
  const attempts = run.run_attempt;
  if (typeof attempts !== "number" || !Number.isInteger(attempts) || attempts < 1) throw new Error(`run ${String(run.id)} gives no run_attempt`);
  return attempts;
}

// Une ligne du journal de lancement, versionné à côté du fichier de campagne
// (décision 7). Elle s'écrit « en cours » (`databaseId` nul) avant le
// lancement, l'heure du lancement relevée, puis se complète avec l'exécution
// créée : une coupure entre les deux ne perd jamais un lancement. `attempts` :
// rempli après coup, une entrée par tentative, relances comprises.
export interface JournalEntry extends Launch {
  dispatchedAt: string;
  databaseId: number | null;
  headSha: string | null;
  createdAt: string | null;
  attempts: AttemptStart[];
}

// Format 3 : `beforeRunId` (relecture de Gemini de 3bd0b69, bloquant 1).
// Format 4 (#317) : `kit`, et `rehearsal` pour une répétition. Le journal
// versionné de décembre reste au format 3 ; le rapport le lit toujours.
export const JOURNAL_FORMAT = "phase-d-launches/4";

export interface Journal {
  format: typeof JOURNAL_FORMAT;
  // Le kit dont le journal suit l'ordre, et son empreinte (`sha256:…`).
  kit: { path: string; digest: string };
  // La branche d'une répétition (`rehearse`) : un seul lancement, de
  // diagnostic. Absente pour une campagne, lancée sur main.
  rehearsal?: string;
  benchCommit: string;
  // Espacement appliqué entre deux lancements : 65 s hors des tests.
  spacingMs: number;
  // La dernière exécution de « Mesures » lancée à la main sur main, lue au
  // départ de `launch`, avant tout lancement ; `null` s'il n'y en avait
  // aucune. Aucune exécution d'identifiant inférieur ou égal n'est jamais
  // celle d'un lancement du journal.
  beforeRunId: number | null;
  launches: JournalEntry[];
}

// Écart d'horloge toléré entre la machine qui lance et GitHub.
export const CLOCK_SKEW_MS = 60_000;

// `lastId` : la dernière exécution connue, d'où le lancement suivant attend
// une exécution plus récente.
export type ResumePoint =
  | { ok: true; resolved?: { index: number; run: CreatedRun }; next: number; lastId: number | null }
  | { ok: false; reason: string };

// Où reprendre (`resume`), d'après le journal et les exécutions de « Mesures »
// lancées à la main sur main. Seules comptent les exécutions plus récentes
// que `beforeRunId` et que celles du journal. Seule la dernière entrée peut
// être en cours : elle se résout par la seule de ces exécutions créée après
// son lancement (à l'écart d'horloge près). Aucune autre ne doit exister. Au
// moindre doute, rien ne se lance.
export function resumePoint(journal: Journal, dispatchRuns: readonly CreatedRun[]): ResumePoint {
  const launches = journal.launches;
  const inProgress = launches.flatMap((entry, index) => (entry.databaseId === null ? [index] : []));
  if (inProgress.some((index) => index !== launches.length - 1)) return { ok: false, reason: `launch ${launches[inProgress[0]!]!.rank} is in progress but not the last of the journal` };
  for (const entry of launches) {
    if (entry.databaseId !== null && entry.headSha !== journal.benchCommit) return { ok: false, reason: `launch ${entry.rank} ran on ${entry.headSha}, not on the bench commit ${journal.benchCommit}` };
  }
  const consigned = launches.flatMap(({ databaseId }) => (databaseId === null ? [] : [databaseId]));
  const known = journal.beforeRunId === null ? consigned : [journal.beforeRunId, ...consigned];
  const lastId = known.length === 0 ? null : Math.max(...known);
  const after = dispatchRuns.filter(({ databaseId }) => lastId === null || databaseId > lastId).toSorted((a, b) => a.databaseId - b.databaseId);

  const pending = inProgress.length === 0 ? undefined : launches.at(-1)!;
  let resolved: { index: number; run: CreatedRun } | undefined;
  let unknown = after;
  if (pending !== undefined) {
    const since = Date.parse(pending.dispatchedAt) - CLOCK_SKEW_MS;
    const matches = after.filter(({ createdAt }) => Date.parse(createdAt) >= since);
    if (matches.length === 0) {
      return {
        ok: false,
        reason: `launch ${pending.rank} is in progress in the journal, and no run of ${MEASURES_WORKFLOW} was dispatched on main after it. If Actions shows no run for it either, its dispatch failed: remove its entry (rank ${pending.rank}) from the journal, then resume`,
      };
    }
    if (matches.length > 1) return { ok: false, reason: `launch ${pending.rank} is in progress in the journal, and runs ${matches.map(({ databaseId }) => databaseId).join(", ")} could be its run` };
    resolved = { index: launches.length - 1, run: matches[0]! };
    unknown = after.filter(({ databaseId }) => databaseId !== matches[0]!.databaseId);
  }
  if (unknown.length > 0) return { ok: false, reason: `run ${unknown[0]!.databaseId} of ${MEASURES_WORKFLOW}, dispatched on main, is not in the journal` };
  return { ok: true, ...(resolved === undefined ? {} : { resolved }), next: launches.length, lastId: resolved?.run.databaseId ?? lastId };
}
