// Lanceur des 15 mesures de la phase D (#239, étape 3 ; #293), lancé par
// Karim depuis un arbre propre au commit du banc (décision 3 du 10/12). Le
// journal s'écrit hors du dépôt.
//
//   node scripts/launch-phase-d.ts plan <benchCommit>
//     À blanc, avant `launch` : les mêmes prérequis, puis les quinze rangs avec
//     leur candidat et la commande `gh` exacte. Ne lance rien, n'écrit rien.
//
//   node scripts/launch-phase-d.ts launch <benchCommit> <journal.json>
//     Relève d'abord, dans le journal, la dernière exécution lancée à la main
//     sur main (`beforeRunId`) : aucune exécution antérieure n'est jamais
//     celle d'un lancement. Puis, dans l'ordre du kit, pour chaque mesure :
//     écrit l'entrée « en cours »
//     (rang, candidat, heure), lance (`gh workflow run measures.yml --ref
//     main`, avec `-f candidate=…` pour un run), relit l'exécution créée,
//     s'arrête net si elle n'est pas sur le commit du banc ou si aucune
//     nouvelle exécution n'apparaît, complète l'entrée, puis attend 65 s.
//     Refuse avant le premier lancement : journal déjà présent ou dans le
//     dépôt, HEAD ou origin/main autre que le commit du banc, arbre modifié,
//     candidat refusé par la validation du workflow, exécution de
//     « Mesures » en cours ou en file.
//
//   node scripts/launch-phase-d.ts resume <journal.json>
//     Après une coupure : mêmes prérequis, au commit du banc du journal ;
//     résout l'entrée « en cours » par l'exécution créée après son heure,
//     vérifie qu'aucun lancement de main n'échappe au journal, puis reprend au
//     rang suivant. Au moindre doute, s'arrête sans rien lancer.
//
//   node scripts/launch-phase-d.ts starts [--partial] <journal.json>
//     Après les exécutions (relances comprises), remplit `attempts` : pour
//     chaque tentative, la création et le démarrage réel du job
//     `measures / reference`, lus sur l'API ; un job repris par une relance
//     partielle s'écrit avec ceux de la tentative où il a tourné. Refuse sans
//     rien écrire tant qu'un de ces jobs n'a pas démarré, sur un journal vide,
//     et sur un journal de moins de lancements que le kit, sauf avec
//     `--partial` (#297, point 2).
//
// `gh` et `git` sont appelés sans shell. Aucune valeur n'est interpolée dans
// une commande.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { checkKitCampaign, KIT_CAMPAIGN_PATH } from "../score/kit-campaign.ts";
import { ROOT } from "../shared/root.ts";
import { checkCandidateInput } from "./candidate-input.ts";
import {
  type AttemptStart,
  attemptStart,
  createdRunProblems,
  type CreatedRun,
  dispatchArgs,
  type Journal,
  type JournalEntry,
  JOURNAL_FORMAT,
  type Json,
  type Launch,
  launchPlan,
  launchStarts,
  MEASURES_WORKFLOW,
  resumePoint,
  runAttempts,
  SPACING_MS,
  startsScope,
} from "./phase-d-launches.ts";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// Attentes, réglables par l'environnement pour les tests seulement
// (tests/launch-phase-d.test.ts) : l'espacement appliqué s'écrit dans le
// journal, où un réglage autre que 65 s se voit.
function delayFromEnv(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) fail(`${name} must be a number of milliseconds: ${value}`);
  return Number(value);
}
const SPACING = delayFromEnv("MB_PHASE_D_SPACING_MS", SPACING_MS);
// Attente de l'apparition de l'exécution créée par un lancement.
const POLL_MS = delayFromEnv("MB_PHASE_D_POLL_MS", 5_000);
const POLLS = 12;

// Délai de chaque appel à gh et à git, et attente entre deux essais d'une lecture.
const CALL_TIMEOUT_MS = delayFromEnv("MB_PHASE_D_GH_TIMEOUT_MS", 60_000);
const RETRY_MS = delayFromEnv("MB_PHASE_D_RETRY_MS", 5_000);
const READ_TRIES = 3;

// Échec d'un appel à gh ou à git, avec ce que l'outil a dit.
class CallFailed extends Error {}

function call(tool: "gh" | "git", args: string[]): string {
  try {
    return execFileSync(tool, args, { cwd: ROOT, encoding: "utf8", timeout: CALL_TIMEOUT_MS, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    const { signal, stderr } = error as { signal?: string | null; stderr?: string };
    const said = signal === "SIGTERM" ? `timed out after ${CALL_TIMEOUT_MS} ms` : (stderr ?? String(error)).trim();
    throw new CallFailed(`${tool} ${args.join(" ")}: ${said}`);
  }
}

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Une lecture se réessaie, après une courte attente : elle ne change rien.
function read(tool: "gh" | "git", args: string[]): string {
  for (let attempt = 1; ; attempt++) {
    try {
      return call(tool, args);
    } catch (error) {
      if (!(error instanceof CallFailed) || attempt === READ_TRIES) throw error;
      console.log(`${(error as Error).message}: try ${attempt + 1} of ${READ_TRIES} in ${RETRY_MS} ms`);
      pause(RETRY_MS);
    }
  }
}

const gh = (args: string[]): string => read("gh", args);
const git = (args: string[]): string => read("git", args).trim();
// Un lancement ne se réessaie jamais : un second essai pourrait créer une
// seconde exécution. Son échec laisse l'entrée « en cours » ; `resume` la résout.
const ghDispatch = (args: string[]): string => call("gh", args);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function writeJournal(path: string, journal: Journal): void {
  writeFileSync(`${path}.partial`, `${JSON.stringify(journal, null, 2)}\n`);
  renameSync(`${path}.partial`, path);
}

// Exécutions de « Mesures » lancées à la main sur main, la plus récente en
// tête : une exécution lancée sur une branche, ou d'un autre événement, n'en
// est jamais une.
function dispatchRuns(limit: number): CreatedRun[] {
  const runs = JSON.parse(gh(["run", "list", "--workflow", MEASURES_WORKFLOW, "--event", "workflow_dispatch", "--branch", "main", "--limit", String(limit), "--json", "databaseId,headSha,createdAt,headBranch,event"])) as (CreatedRun & { headBranch: string; event: string })[];
  return runs
    .filter(({ headBranch, event }) => headBranch === "main" && event === "workflow_dispatch")
    .map(({ databaseId, headSha, createdAt }) => ({ databaseId, headSha, createdAt }))
    .toSorted((a, b) => b.databaseId - a.databaseId);
}

const latestDispatch = (): CreatedRun | undefined => dispatchRuns(20)[0];

function runsByConfiguration(): Map<string, string[]> {
  const dir = join(ROOT, "results/configurations");
  return new Map(
    readdirSync(dir)
      .filter((file) => file.endsWith(".json"))
      .map((file) => {
        const { id, runs } = JSON.parse(readFileSync(join(dir, file), "utf8")) as { id: string; runs: string[] };
        return [id, runs];
      }),
  );
}

// Prérequis d'un départ, tous vérifiés avant tout lancement : l'arbre propre
// au commit du banc, publié sur main ; les quinze candidats acceptés par la
// validation du workflow ; aucune exécution de « Mesures » en cours ou en
// file, de quelque événement que ce soit, sauf celles du journal (`ours`).
function prerequisites(benchCommit: string, ours: ReadonlySet<number> = new Set()): Launch[] {
  if (!/^[0-9a-f]{40}$/.test(benchCommit)) fail(`The bench commit must be a full SHA: ${benchCommit}`);
  git(["fetch", "--quiet", "origin"]);
  const head = git(["rev-parse", "HEAD"]);
  const originMain = git(["rev-parse", "origin/main"]);
  if (head !== benchCommit || originMain !== benchCommit) fail(`Refused: HEAD is ${head} and origin/main ${originMain}, where the bench commit is ${benchCommit}`);
  const porcelain = git(["status", "--porcelain"]);
  if (porcelain !== "") fail(`Refused: the worktree is not clean:\n${porcelain}`);

  const kit = checkKitCampaign(JSON.parse(readFileSync(join(ROOT, KIT_CAMPAIGN_PATH), "utf8")), KIT_CAMPAIGN_PATH);
  const plan = launchPlan(kit, runsByConfiguration());
  for (const { candidate } of plan) {
    const result = checkCandidateInput(candidate, ROOT);
    if (!result.ok) fail(result.reason);
  }
  const runs = JSON.parse(gh(["run", "list", "--workflow", MEASURES_WORKFLOW, "--limit", "100", "--json", "databaseId,status"])) as { databaseId: number; status: string }[];
  const active = runs.find(({ databaseId, status }) => status !== "completed" && !ours.has(databaseId));
  if (active !== undefined) fail(`Refused: run ${active.databaseId} of ${MEASURES_WORKFLOW} is ${active.status}: nothing else may run, wait for it to end`);
  return plan;
}

// Le journal s'écrit hors du dépôt, dans un dossier qui existe : dans le
// dépôt, il salirait l'arbre qu'une reprise vérifie.
function checkJournalPath(journalPath: string): string {
  const path = resolve(journalPath);
  if (!existsSync(dirname(path))) fail(`${journalPath}: no directory ${dirname(path)}`);
  const fromRoot = relative(ROOT, path);
  if (!fromRoot.startsWith("..") && !isAbsolute(fromRoot)) fail(`${journalPath}: write the journal outside the repository (${ROOT})`);
  return path;
}

const resumeHint = (journalPath: string) => `To go on: node scripts/launch-phase-d.ts resume ${journalPath}`;

// Les lancements à partir de l'index `from` du plan. L'entrée « en cours »
// s'écrit avant chaque lancement ; elle se complète avec l'exécution relue.
// `lastId` : la dernière exécution connue ; celle d'un lancement est plus récente.
async function launchFrom(journalPath: string, journal: Journal, plan: readonly Launch[], from: number, lastId: number | null): Promise<void> {
  let previousId = lastId;
  const isNew = (run: CreatedRun | undefined): run is CreatedRun => run !== undefined && (previousId === null || run.databaseId > previousId);
  for (let index = from; index < plan.length; index++) {
    const launch = plan[index]!;
    const entry: JournalEntry = { ...launch, dispatchedAt: new Date().toISOString(), databaseId: null, headSha: null, createdAt: null, attempts: [] };
    journal.launches.push(entry);
    writeJournal(journalPath, journal);
    ghDispatch(dispatchArgs(launch.candidate));
    let run = latestDispatch();
    for (let poll = 0; poll < POLLS && !isNew(run); poll++) {
      await sleep(POLL_MS);
      run = latestDispatch();
    }
    if (!isNew(run)) fail(`Launch ${launch.rank} (${launch.launch}) stopped: no new run of ${MEASURES_WORKFLOW} on main. ${resumeHint(journalPath)}`);
    const problems = createdRunProblems(run, journal.benchCommit, previousId);
    Object.assign(entry, { databaseId: run.databaseId, headSha: run.headSha, createdAt: run.createdAt });
    writeJournal(journalPath, journal);
    if (problems.length > 0) fail(`Launch ${launch.rank} (${launch.launch}) stopped: ${problems.join("; ")}`);
    console.log(`${launch.rank} ; ${launch.launch} ; ${run.databaseId} ; ${run.createdAt}`);
    previousId = run.databaseId;
    if (index < plan.length - 1) await sleep(SPACING);
  }
}

async function launch(benchCommit: string, journalArg: string): Promise<void> {
  const journalPath = checkJournalPath(journalArg);
  if (existsSync(journalPath)) fail(`${journalPath} exists: a journal is never overwritten. ${resumeHint(journalPath)}`);
  const plan = prerequisites(benchCommit);
  // Écrit avant tout lancement : si celui du rang 1 échoue, `resume` sait
  // quelles exécutions précèdent la campagne.
  const journal: Journal = { format: JOURNAL_FORMAT, benchCommit, spacingMs: SPACING, beforeRunId: latestDispatch()?.databaseId ?? null, launches: [] };
  writeJournal(journalPath, journal);
  await launchFrom(journalPath, journal, plan, 0, journal.beforeRunId);
}

// Mode à blanc : les prérequis de `launch`, puis les quinze lancements et la
// commande exacte de chacun. Ni lancement, ni journal.
function plan(benchCommit: string): void {
  const launches = prerequisites(benchCommit);
  for (const { rank, launch, candidate } of launches) console.log(`${rank} ; ${launch} ; ${candidate === "" ? "(reference)" : candidate} ; gh ${dispatchArgs(candidate).join(" ")}`);
  console.log(`Prerequisites met at ${benchCommit}: nothing launched, nothing written.`);
}

function readJournal(journalPath: string): Journal {
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as Journal;
  if (journal.format !== JOURNAL_FORMAT) fail(`Nothing launched: ${journalPath} is in format ${String(journal.format)}, where ${JOURNAL_FORMAT} is expected`);
  if (journal.beforeRunId !== null && !Number.isInteger(journal.beforeRunId)) fail(`Nothing launched: ${journalPath} gives beforeRunId ${JSON.stringify(journal.beforeRunId)}, not a run identifier or null`);
  return journal;
}

async function resume(journalArg: string): Promise<void> {
  const journalPath = checkJournalPath(journalArg);
  const journal = readJournal(journalPath);
  // Les 100 dernières exécutions lancées à la main sur main : plus que la campagne.
  const point = resumePoint(journal, dispatchRuns(100));
  if (!point.ok) fail(`Nothing launched: ${point.reason}. Check the runs of ${MEASURES_WORKFLOW} in Actions before going on.`);
  const ours = new Set(journal.launches.flatMap(({ databaseId }) => (databaseId === null ? [] : [databaseId])));
  if (point.resolved !== undefined) ours.add(point.resolved.run.databaseId);
  const plan = prerequisites(journal.benchCommit, ours);
  for (const [index, entry] of journal.launches.entries()) {
    if (plan[index]?.rank !== entry.rank || plan[index]?.candidate !== entry.candidate) fail(`Nothing launched: launch ${entry.rank} of the journal is not launch ${index + 1} of the kit`);
  }
  if (point.resolved !== undefined) {
    const { index, run } = point.resolved;
    const entry = journal.launches[index]!;
    Object.assign(entry, { databaseId: run.databaseId, headSha: run.headSha, createdAt: run.createdAt });
    writeJournal(journalPath, journal);
    const problems = createdRunProblems(run, journal.benchCommit, null);
    if (problems.length > 0) fail(`Launch ${entry.rank} (${entry.launch}) stopped: ${problems.join("; ")}`);
    console.log(`${entry.rank} ; ${entry.launch} ; ${run.databaseId} ; ${run.createdAt} (found again)`);
  }
  if (point.next >= plan.length) {
    console.log(`The ${plan.length} launches are in the journal: nothing to resume.`);
    return;
  }
  if (journal.launches.length > 0) await sleep(SPACING);
  await launchFrom(journalPath, journal, plan, point.next, point.lastId);
}

function starts(journalArg: string, partial: boolean): void {
  const journalPath = resolve(journalArg);
  const journal = readJournal(journalPath);
  const expected = checkKitCampaign(JSON.parse(readFileSync(join(ROOT, KIT_CAMPAIGN_PATH), "utf8")), KIT_CAMPAIGN_PATH).phaseD.length;
  const scope = startsScope(journal.launches.length, expected, partial);
  if (scope !== null) fail(`Nothing written: ${scope}`);
  const problems: string[] = [];
  for (const entry of journal.launches) {
    if (entry.databaseId === null) {
      problems.push(`${entry.rank} (${entry.launch}) is in progress in the journal. ${resumeHint(journalPath)}`);
      continue;
    }
    const attempts = runAttempts(JSON.parse(gh(["api", `repos/{owner}/{repo}/actions/runs/${entry.databaseId}`])) as Json);
    // Chaque tentative se lit avec les précédentes : un job repris prend le
    // démarrage de celle où il a tourné.
    const read: (AttemptStart | "pending")[] = [];
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const earlier = read.filter((known): known is AttemptStart => known !== "pending");
      read.push(attemptStart(attempt, JSON.parse(gh(["api", `repos/{owner}/{repo}/actions/runs/${entry.databaseId}/attempts/${attempt}/jobs?per_page=100`])) as Json, earlier));
    }
    const result = launchStarts(read);
    if (result.ok) entry.attempts = result.attempts;
    else problems.push(`${entry.rank} (${entry.launch}), run ${entry.databaseId}, ${result.reason}`);
  }
  if (problems.length > 0) fail(`Nothing written:\n${problems.join("\n")}`);
  writeJournal(journalPath, journal);
  for (const entry of journal.launches) for (const { attempt, jobCreatedAt, startedAt, note } of entry.attempts) console.log(`${entry.rank} ; ${entry.launch} ; ${entry.databaseId}.${attempt} ; created ${entry.createdAt} ; job created ${jobCreatedAt} ; started ${startedAt}${note === undefined ? "" : ` ; ${note}`}`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "launch" && args.length === 2) await launch(args[0]!, args[1]!);
  else if (command === "resume" && args.length === 1) await resume(args[0]!);
  else if (command === "starts" && args.length === 1) starts(args[0]!, false);
  else if (command === "starts" && args.length === 2 && args[0] === "--partial") starts(args[1]!, true);
  else if (command === "plan" && args.length === 1) plan(args[0]!);
  else fail("Usage: node scripts/launch-phase-d.ts plan <benchCommit> | launch <benchCommit> <journal.json> | resume <journal.json> | starts [--partial] <journal.json>");
} catch (error) {
  if (!(error instanceof CallFailed)) throw error;
  // Arrêt propre : le journal est déjà écrit, l'entrée en cours comprise.
  const journal = command === "launch" ? args[1] : args.at(-1);
  fail(`Stopped: ${error.message}${command === "starts" || command === "plan" || journal === undefined ? "" : `\n${resumeHint(resolve(journal))}`}`);
}
