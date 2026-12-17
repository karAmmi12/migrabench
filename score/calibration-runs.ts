// Toutes les exécutions d'étalonnage d'une campagne `campaign/2` (#249, sorti
// du complément de #239 ; revue de conception validée par Karim le 04/12, avec
// sa correction sur l'expiration). Lancer deux étalonnages et garder le plus
// favorable n'est pas possible : la règle désigne l'étalonnage retenu.
//
// - Le fichier de campagne liste toutes les tentatives d'étalonnage lancées
//   depuis le gel des critères, quels que soient leur commit, leur branche,
//   leur événement et leur issue (A1, A3, B1, B3).
// - Il cite un relevé de l'API versionné à côté de lui : GitHub efface les
//   exécutions après 90 jours, la vérification s'appuie ensuite sur ce relevé.
//   Son accord avec l'API se contrôle une fois, en CI, sur la PR qui le
//   versionne (scripts/campaign-provenance.ts).
// - La suite des numéros d'exécution, depuis l'ancre (la dernière exécution
//   créée avant le gel), n'a aucun trou : un trou est une exécution effacée
//   (A2, C1, C2).
// - Est retenue la première tentative réussie, en workflow_dispatch sur main,
//   dont les entrées d'étalonnage sont celles du commit de la campagne, et qui
//   descend de la dernière correction d'une phase D abandonnée (D1, D2). Pas
//   de repli (D3). Une tentative annulée reste listée et comptée (D4).
//
// Fonctions pures, sur des fichiers déjà lus ; les faits Git sont donnés en
// entrée (score/calibration-runs-git.ts).
import { cited, sha256 } from "../shared/digest.ts";
import { ScoreError } from "./input.ts";

export const SNAPSHOT_FORMAT = "calibration-runs/1";
export const CALIBRATION_WORKFLOW = ".github/workflows/calibration.yml";
// Job qui assemble les relevés (un résultat existe s'il réussit) et jobs qui
// les font (#89) ; avant #89, le premier faisait les deux.
export const CALIBRATION_JOB = "calibration";
const PART_JOB = "calibration-part";
// Emplacement d'un fichier de campagne, et du relevé versionné à côté de lui.
// Des noms que Git écrit tels quels, et jamais celui d'un relevé : le contrôle
// en ligne ne verrait pas les autres.
export const CAMPAIGN_PATH = /^results\/campaigns\/(?![^/]*\.calibration-runs\.json$)[A-Za-z0-9._-]+\.json$/;
export const SNAPSHOT_SUFFIX = ".calibration-runs.json";
export const calibrationRunsPath = (campaignPath: string) => `${campaignPath.replace(/\.json$/, "")}${SNAPSHOT_SUFFIX}`;

// Les champs gardent les noms de l'API GitHub.
export interface ApiJob {
  name: string;
  status: string;
  conclusion: string | null;
}

export interface ApiAttempt {
  run_attempt: number;
  status: string;
  conclusion: string | null;
  run_started_at: string;
  jobs: ApiJob[];
}

export interface ApiRun {
  id: number;
  run_number: number;
  run_attempt: number;
  path: string;
  event: string;
  head_branch: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  attempts: ApiAttempt[];
}

// Ce que l'API a rendu, quand, et l'exécution de CI qui l'a relevé.
export interface CalibrationSnapshot {
  format: typeof SNAPSHOT_FORMAT;
  takenAt: string;
  repository: string;
  producedBy: { runId: string; attempt: number };
  runs: ApiRun[];
}

export interface CalibrationAttempt {
  runId: string;
  runNumber: number;
  attempt: number;
  headSha: string;
  event: string;
  conclusion: string;
}

export type DeclaredAttempt = CalibrationAttempt & ({ status: "retained"; reason?: string } | { status: "abandoned"; reason?: string });

// Champ `calibrationRuns` d'un fichier de campagne.
export interface CalibrationRunsDeclaration {
  snapshot: { file: string; digest: string };
  attempts: DeclaredAttempt[];
}

export interface CalibrationFacts {
  // Date du commit de gel des critères.
  frozenAt: string;
  // Le commit a-t-il, sur ces chemins, les fichiers du commit de la campagne ?
  sameInputs: (commit: string, paths: readonly string[]) => boolean;
  // `commit` descend-il de `ancestor`, ou l'est-il ?
  descendsFrom: (commit: string, ancestor: string) => boolean;
  // Le commit change-t-il ces chemins, face à son premier parent ?
  changesInputs: (commit: string, paths: readonly string[]) => boolean;
  // Le commit est-il sur la lignée principale (premiers parents) du commit de
  // la campagne ?
  onMainLine: (commit: string) => boolean;
}

export interface CheckedCalibrationRuns {
  snapshot: { file: string; takenAt: string; producedBy: CalibrationSnapshot["producedBy"] };
  attempts: DeclaredAttempt[];
  retained: DeclaredAttempt;
  // Tentatives listées qui n'ont pas réussi (D4).
  unsuccessful: number;
}

const time = (value: string, what: string) => {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) throw new ScoreError(`${what} is not a date: ${JSON.stringify(value)}`);
  return parsed;
};

// Le gel dont partent les étalonnages d'une campagne : G2 s'il existe (spec
// 07, « Le second gel » ; revue de conception de #310, point 11), sinon le gel
// des critères. Le score, le chargeur et le contrôle en ligne lisent celui-ci.
export function calibrationFreeze(file: { criteriaFreeze?: string; secondFreeze?: string }): string | undefined {
  return file.secondFreeze ?? file.criteriaFreeze;
}

// Dernière exécution créée avant le gel (A2), parmi celles données.
export function anchorRun<R extends { run_number: number; created_at: string }>(runs: readonly R[], frozenAt: string): R {
  const freeze = time(frozenAt, "The date of the criteria freeze");
  const before = runs.filter((run) => time(run.created_at, `The creation of run number ${run.run_number}`) <= freeze);
  const anchor = before.toSorted((a, b) => b.run_number - a.run_number)[0];
  if (anchor === undefined) throw new ScoreError(`No run of ${CALIBRATION_WORKFLOW} created before the criteria freeze (${frozenAt}): the sequence of runs has no anchor`);
  return anchor;
}

function checkSnapshot(snapshot: CalibrationSnapshot, frozenAt: string): void {
  if (snapshot.format !== SNAPSHOT_FORMAT) throw new ScoreError(`The calibration runs snapshot is in format ${String(snapshot.format)}, where ${SNAPSHOT_FORMAT} is expected`);
  const numbers = new Set<number>();
  for (const run of snapshot.runs) {
    if (run.path !== CALIBRATION_WORKFLOW) throw new ScoreError(`Run ${run.id} of the snapshot is of workflow ${run.path}, not ${CALIBRATION_WORKFLOW}`);
    if (numbers.has(run.run_number)) throw new ScoreError(`The snapshot lists run number ${run.run_number} twice`);
    numbers.add(run.run_number);
    if (run.status !== "completed") throw new ScoreError(`Run ${run.id} (number ${run.run_number}) is ${run.status}: what it measures is not known yet`);
    const attempts = run.attempts.map(({ run_attempt }) => run_attempt).toSorted((a, b) => a - b);
    if (attempts.length !== run.run_attempt || attempts.some((attempt, index) => attempt !== index + 1)) {
      throw new ScoreError(`Run ${run.id} has ${run.run_attempt} attempts, and the snapshot gives attempts ${attempts.join(", ")}`);
    }
    for (const attempt of run.attempts) {
      if (attempt.status !== "completed") throw new ScoreError(`Attempt ${attempt.run_attempt} of run ${run.id} is ${attempt.status}`);
    }
  }
  const anchor = anchorRun(snapshot.runs, frozenAt);
  const last = Math.max(...numbers);
  const missing = Array.from({ length: last - anchor.run_number + 1 }, (_, index) => anchor.run_number + index).filter((number) => !numbers.has(number));
  if (missing.length > 0) throw new ScoreError(`The snapshot has no run numbers ${missing.join(", ")} between the anchor ${anchor.run_number} and ${last}: a run left the sequence`);
}

const calibrates = ({ jobs }: ApiAttempt) => jobs.some(({ name, conclusion }) => (name === CALIBRATION_JOB || name.startsWith(PART_JOB)) && conclusion !== "skipped");
const succeeded = ({ jobs }: ApiAttempt) => jobs.some(({ name, conclusion }) => name === CALIBRATION_JOB && conclusion === "success");

interface Found {
  run: ApiRun;
  attempt: ApiAttempt;
  entry: CalibrationAttempt;
}

function found(snapshot: CalibrationSnapshot, frozenAt: string): Found[] {
  checkSnapshot(snapshot, frozenAt);
  const freeze = time(frozenAt, "The date of the criteria freeze");
  return snapshot.runs
    .toSorted((a, b) => a.run_number - b.run_number)
    .flatMap((run) =>
      run.attempts
        .toSorted((a, b) => a.run_attempt - b.run_attempt)
        .filter((attempt) => time(attempt.run_started_at, `The start of attempt ${attempt.run_attempt} of run ${run.id}`) > freeze && calibrates(attempt))
        .map((attempt): Found => ({ run, attempt, entry: { runId: String(run.id), runNumber: run.run_number, attempt: attempt.run_attempt, headSha: run.head_sha, event: run.event, conclusion: attempt.conclusion ?? "none" } })),
    );
}

// Les tentatives d'étalonnage depuis le gel, dans l'ordre des numéros.
export function calibrationAttempts(snapshot: CalibrationSnapshot, frozenAt: string): CalibrationAttempt[] {
  return found(snapshot, frozenAt).map(({ entry }) => entry);
}

// La tentative que désigne la règle (D1, D2).
function ruled(list: readonly Found[], facts: CalibrationFacts, paths: readonly string[], fixes: readonly string[]): Found {
  const eligible = list.filter(
    ({ run, attempt }) => run.event === "workflow_dispatch" && run.head_branch === "main" && succeeded(attempt) && facts.sameInputs(run.head_sha, paths) && fixes.every((fix) => facts.descendsFrom(run.head_sha, fix)),
  );
  const first = eligible.toSorted((a, b) => Date.parse(a.attempt.run_started_at) - Date.parse(b.attempt.run_started_at) || a.run.run_number - b.run.run_number || a.attempt.run_attempt - b.attempt.run_attempt)[0];
  if (first === undefined) throw new ScoreError("The snapshot has no successful workflow_dispatch attempt on main with the calibration inputs of the campaign: no calibration can be retained");
  return first;
}

const key = ({ runId, attempt }: { runId: string; attempt: number }) => `run ${runId} attempt ${attempt}`;

// La liste qu'un fichier de campagne doit porter : toutes les tentatives, la
// désignée retenue, les autres abandonnées avec `reason`, à préciser à la main.
export function proposedAttempts(snapshot: CalibrationSnapshot, facts: CalibrationFacts, paths: readonly string[], fixes: readonly string[], reason: string): DeclaredAttempt[] {
  const list = found(snapshot, facts.frozenAt);
  const chosen = ruled(list, facts, paths, fixes);
  return list.map(({ entry }) => (key(entry) === key(chosen.entry) ? { ...entry, status: "retained" } : { ...entry, status: "abandoned", reason }));
}

export interface CalibrationRunsInputs {
  declared: CalibrationRunsDeclaration;
  snapshot: { path: string; text: string };
  // Le résultat d'étalonnage que cite la campagne.
  calibration: { file: string; digest: string; text: string };
  // Empreinte des entrées d'étalonnage que citent les mesures de la campagne.
  inputsDigest: string;
  // Corrections des phases D abandonnées, et corrections admises de la
  // campagne (score/freeze.ts vérifie qu'elles changent un chemin gelé).
  fixes: readonly string[];
  admittedFixes: readonly string[];
  facts: CalibrationFacts;
}

interface Result {
  environment?: { ciRun?: { runId?: unknown; attempt?: unknown }; benchCommit?: unknown; calibrationInputs?: { digest?: unknown; paths?: unknown } };
}

export function checkCalibrationRuns({ declared, snapshot: file, calibration, inputsDigest, fixes, admittedFixes, facts }: CalibrationRunsInputs): CheckedCalibrationRuns {
  if (declared.snapshot.file !== file.path || declared.snapshot.digest !== cited(sha256(file.text))) {
    throw new ScoreError(`The campaign cites ${declared.snapshot.file} with digest ${declared.snapshot.digest}, where ${file.path} has ${cited(sha256(file.text))}`);
  }
  if (cited(sha256(calibration.text)) !== calibration.digest) throw new ScoreError(`The campaign cites ${calibration.file} with digest ${calibration.digest}, where the file has ${cited(sha256(calibration.text))}`);
  const { ciRun, benchCommit, calibrationInputs } = (JSON.parse(calibration.text) as Result).environment ?? {};
  const paths = calibrationInputs?.paths;
  if (typeof ciRun?.runId !== "string" || !Array.isArray(paths) || calibrationInputs?.digest !== inputsDigest) {
    throw new ScoreError(`${calibration.file} does not record its CI run and the calibration inputs the measures cite (${inputsDigest})`);
  }
  const snapshot = JSON.parse(file.text) as CalibrationSnapshot;
  const list = found(snapshot, facts.frozenAt);

  const byKey = new Map<string, DeclaredAttempt>();
  for (const attempt of declared.attempts) {
    if (byKey.has(key(attempt))) throw new ScoreError(`The campaign lists ${key(attempt)} twice`);
    byKey.set(key(attempt), attempt);
  }
  for (const { entry } of list) {
    const given = byKey.get(key(entry));
    if (given === undefined) throw new ScoreError(`The campaign leaves out ${key(entry)}, a calibration attempt since the criteria freeze`);
    const differing = (Object.keys(entry) as (keyof CalibrationAttempt)[]).filter((field) => given[field] !== entry[field]);
    if (differing.length > 0) throw new ScoreError(`The campaign gives ${differing.map((field) => `${field} ${String(given[field])}`).join(", ")} for ${key(entry)}, where the snapshot gives ${differing.map((field) => String(entry[field])).join(", ")}`);
  }
  const known = new Set(list.map(({ entry }) => key(entry)));
  const extra = [...byKey.keys()].filter((name) => !known.has(name));
  if (extra.length > 0) throw new ScoreError(`The campaign lists ${extra.join(", ")}, which the snapshot does not have`);

  // Une correction déclarée écarte des étalonnages (D2) : un commit quelconque
  // permettrait d'écarter le défavorable (revue de spec de #249).
  for (const fix of fixes) {
    if (!facts.onMainLine(fix) || (!admittedFixes.includes(fix) && !facts.changesInputs(fix, paths as string[]))) {
      throw new ScoreError(`${fix}, given as the fix of abandoned measures, is not a correction of the bench: a fix is on the main line of the campaign's commit, and is an admitted fix of the campaign or a change of the calibration inputs`);
    }
  }
  const chosen = ruled(list, facts, paths as string[], fixes);
  const retained = declared.attempts.filter(({ status }) => status === "retained");
  if (retained.length !== 1 || key(retained[0] as DeclaredAttempt) !== key(chosen.entry)) {
    throw new ScoreError(`The campaign retains ${retained.length === 0 ? "no attempt" : retained.map(key).join(", ")}: the first successful attempt on main is ${key(chosen.entry)}, and only it is retained`);
  }
  for (const attempt of declared.attempts) {
    if (attempt.status !== "retained" && attempt.status !== "abandoned") throw new ScoreError(`The campaign gives ${key(attempt)} the status ${String((attempt as { status: unknown }).status)}`);
    if (attempt.status === "abandoned" && (typeof attempt.reason !== "string" || attempt.reason === "")) throw new ScoreError(`The campaign abandons ${key(attempt)} without a reason`);
  }
  if (ciRun.runId !== chosen.entry.runId || ciRun.attempt !== chosen.entry.attempt || benchCommit !== chosen.entry.headSha) {
    throw new ScoreError(`${calibration.file}: the cited calibration comes from run ${ciRun.runId} attempt ${String(ciRun.attempt)} at ${String(benchCommit)}, where the retained one is ${key(chosen.entry)} at ${chosen.entry.headSha}`);
  }
  return {
    snapshot: { file: file.path, takenAt: snapshot.takenAt, producedBy: snapshot.producedBy },
    attempts: declared.attempts,
    retained: retained[0] as DeclaredAttempt,
    unsuccessful: list.filter(({ attempt }) => !succeeded(attempt)).length,
  };
}
