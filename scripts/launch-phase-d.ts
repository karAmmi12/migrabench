// Lanceur des mesures d'une campagne : les 15 de la phase D (#239, étape 3 ;
// #293), les 25 du cadrage (#317), lancé par Karim depuis un arbre propre au
// commit du banc (décision 3 du 10/12). Le journal s'écrit hors du dépôt.
//
// `--kit` : prompts/as-is/campaign.json ou prompts/framing/campaign.json, sans
// valeur par défaut, pour qu'un oubli ne lance pas l'autre campagne. Le
// journal porte le kit et son empreinte ; `resume` et `starts` l'y lisent, et
// refusent un kit qui a changé.
//
//   node scripts/launch-phase-d.ts plan --kit <kit> <benchCommit>
//     À blanc, avant `launch` : les mêmes prérequis, puis chaque rang avec
//     son candidat et la commande `gh` exacte. Ne lance rien, n'écrit rien.
//
//   node scripts/launch-phase-d.ts launch --kit <kit> <benchCommit> <journal.json>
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
//     ordre incomplet, candidat refusé par la validation du workflow,
//     exécution de « Mesures » en cours ou en file.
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
//     sur un journal de plus de lancements que le kit, et sur un journal de
//     moins de lancements, sauf avec `--partial` (#297, point 2). Signale les
//     lancements qui n'ont pas démarré après le précédent, sans refuser.
//
//   node scripts/launch-phase-d.ts rehearse <branche> <journal.json>
//     Répétition (#317) : un seul lancement de diagnostic, le premier candidat
//     du kit AS-IS, sur une branche publiée dont HEAD est la tête, jamais sur
//     main. Hors de main, le workflow ne compte aucune mesure. `starts` lit
//     son journal ; `resume` le refuse.
//
// `gh` et `git` sont appelés sans shell. Aucune valeur n'est interpolée dans
// une commande.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FRAMING_KIT_CAMPAIGN } from "../runner/agent-run/framing.ts";
import { checkKitCampaign, FRAMING_KIT_CAMPAIGN_FORMAT, KIT_CAMPAIGN_FORMAT, KIT_CAMPAIGN_PATH, type KitCampaign } from "../score/kit-campaign.ts";
import { ScoreError } from "../score/input.ts";
import { cited, sha256 } from "../shared/digest.ts";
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
  kitOrderProblem,
  type Json,
  type Launch,
  launchPlan,
  launchStarts,
  MEASURES_WORKFLOW,
  resumePoint,
  runAttempts,
  SPACING_MS,
  startsOutOfOrder,
  startsRefusal,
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

// Exécutions de « Mesures » lancées à la main sur main (ou sur la branche
// d'une répétition), la plus récente en tête : une exécution lancée sur une
// autre branche, ou d'un autre événement, n'en est jamais une.
function dispatchRuns(limit: number, branch = "main"): CreatedRun[] {
  const runs = JSON.parse(gh(["run", "list", "--workflow", MEASURES_WORKFLOW, "--event", "workflow_dispatch", "--branch", branch, "--limit", String(limit), "--json", "databaseId,headSha,createdAt,headBranch,event"])) as (CreatedRun & { headBranch: string; event: string })[];
  return runs
    .filter(({ headBranch, event }) => headBranch === branch && event === "workflow_dispatch")
    .map(({ databaseId, headSha, createdAt }) => ({ databaseId, headSha, createdAt }))
    .toSorted((a, b) => b.databaseId - a.databaseId);
}

const latestDispatch = (branch?: string): CreatedRun | undefined => dispatchRuns(20, branch)[0];

interface VersionedConfiguration {
  id: string;
  framing: string;
  runs: string[];
}

function versionedConfigurations(): VersionedConfiguration[] {
  const dir = join(ROOT, "results/configurations");
  return readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => JSON.parse(readFileSync(join(dir, file), "utf8")) as VersionedConfiguration);
}

// Les deux kits qui se lancent, chacun dans son format.
const KIT_FORMATS: Readonly<Record<string, KitCampaign["format"]>> = {
  [KIT_CAMPAIGN_PATH]: KIT_CAMPAIGN_FORMAT,
  [FRAMING_KIT_CAMPAIGN]: FRAMING_KIT_CAMPAIGN_FORMAT,
};
const KIT_OPTIONS = Object.keys(KIT_FORMATS).map((path) => `--kit ${path}`).join(" or ");

interface GivenKit {
  path: string;
  digest: string;
  campaign: KitCampaign;
}

function readKit(path: string): GivenKit {
  if (!existsSync(join(ROOT, path))) fail(`Refused: no kit ${path} in the tree`);
  const text = readFileSync(join(ROOT, path), "utf8");
  const campaign = checkKitCampaign(JSON.parse(text), path);
  if (campaign.format !== KIT_FORMATS[path]) fail(`Refused: ${path} is in format ${campaign.format}, where ${KIT_FORMATS[path]} is expected`);
  return { path, digest: cited(sha256(text)), campaign };
}

// Le kit d'un journal : le même fichier, à l'octet.
function journalKit(journalPath: string, journal: Journal): GivenKit {
  const { path, digest } = (journal.kit ?? {}) as Partial<Journal["kit"]>;
  if (path === undefined || !Object.hasOwn(KIT_FORMATS, path)) fail(`Nothing done: ${journalPath} names the kit ${String(path)}, not one of ${Object.keys(KIT_FORMATS).join(", ")}`);
  const kit = readKit(path);
  if (kit.digest !== digest) fail(`Nothing done: ${path} has changed since the journal: ${kit.digest}, where ${journalPath} gives ${String(digest)}`);
  return kit;
}

// Arbre propre, au commit du banc, publié en tête de la branche.
function checkTree(benchCommit: string, branch: string): void {
  git(["fetch", "--quiet", "origin"]);
  const head = git(["rev-parse", "HEAD"]);
  const published = git(["rev-parse", `origin/${branch}`]);
  if (head !== benchCommit || published !== benchCommit) fail(`Refused: HEAD is ${head} and origin/${branch} ${published}, where the bench commit is ${benchCommit}`);
  const porcelain = git(["status", "--porcelain"]);
  if (porcelain !== "") fail(`Refused: the worktree is not clean:\n${porcelain}`);
}

// Les lancements d'un ordre complet, chaque candidat accepté par la validation
// du workflow.
function checkedPlan({ path, campaign }: GivenKit): Launch[] {
  const configurations = versionedConfigurations();
  const incomplete = kitOrderProblem(campaign, configurations);
  if (incomplete !== null) fail(`Refused: ${path}: ${incomplete}`);
  const plan = launchPlan(campaign, new Map(configurations.map(({ id, runs }) => [id, runs])));
  for (const { candidate } of plan) {
    const result = checkCandidateInput(candidate, ROOT);
    if (!result.ok) fail(result.reason);
  }
  return plan;
}

// Aucune exécution de « Mesures » en cours ou en file, de quelque événement
// que ce soit, sauf celles du journal (`ours`).
function checkNothingRuns(ours: ReadonlySet<number>): void {
  const runs = JSON.parse(gh(["run", "list", "--workflow", MEASURES_WORKFLOW, "--limit", "100", "--json", "databaseId,status"])) as { databaseId: number; status: string }[];
  const active = runs.find(({ databaseId, status }) => status !== "completed" && !ours.has(databaseId));
  if (active !== undefined) fail(`Refused: run ${active.databaseId} of ${MEASURES_WORKFLOW} is ${active.status}: nothing else may run, wait for it to end`);
}

// Prérequis d'un départ, tous vérifiés avant tout lancement. Le kit se lit
// après le contrôle de l'arbre : c'est celui du commit du banc.
function prerequisites(kitPath: string, benchCommit: string, ours: ReadonlySet<number> = new Set()): { kit: GivenKit; plan: Launch[] } {
  if (!Object.hasOwn(KIT_FORMATS, kitPath)) fail(`Name the kit: ${KIT_OPTIONS}`);
  if (!/^[0-9a-f]{40}$/.test(benchCommit)) fail(`The bench commit must be a full SHA: ${benchCommit}`);
  checkTree(benchCommit, "main");
  const kit = readKit(kitPath);
  const plan = checkedPlan(kit);
  checkNothingRuns(ours);
  return { kit, plan };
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
const REHEARSAL_HINT = `A rehearsal is never resumed: look for its run of ${MEASURES_WORKFLOW} in Actions before anything else.`;

// Les lancements à partir de l'index `from` du plan. L'entrée « en cours »
// s'écrit avant chaque lancement ; elle se complète avec l'exécution relue.
// `lastId` : la dernière exécution connue ; celle d'un lancement est plus récente.
async function launchFrom(journalPath: string, journal: Journal, plan: readonly Launch[], from: number, lastId: number | null): Promise<void> {
  const hint = journal.rehearsal === undefined ? resumeHint(journalPath) : REHEARSAL_HINT;
  let previousId = lastId;
  const isNew = (run: CreatedRun | undefined): run is CreatedRun => run !== undefined && (previousId === null || run.databaseId > previousId);
  for (let index = from; index < plan.length; index++) {
    const launch = plan[index]!;
    const entry: JournalEntry = { ...launch, dispatchedAt: new Date().toISOString(), databaseId: null, headSha: null, createdAt: null, attempts: [] };
    journal.launches.push(entry);
    writeJournal(journalPath, journal);
    ghDispatch(dispatchArgs(launch.candidate, journal.rehearsal));
    let run = latestDispatch(journal.rehearsal);
    for (let poll = 0; poll < POLLS && !isNew(run); poll++) {
      await sleep(POLL_MS);
      run = latestDispatch(journal.rehearsal);
    }
    if (!isNew(run)) fail(`Launch ${launch.rank} (${launch.launch}) stopped: no new run of ${MEASURES_WORKFLOW} on ${journal.rehearsal ?? "main"}. ${hint}`);
    const problems = createdRunProblems(run, journal.benchCommit, previousId);
    Object.assign(entry, { databaseId: run.databaseId, headSha: run.headSha, createdAt: run.createdAt });
    writeJournal(journalPath, journal);
    if (problems.length > 0) fail(`Launch ${launch.rank} (${launch.launch}) stopped: ${problems.join("; ")}`);
    console.log(`${launch.rank} ; ${launch.launch} ; ${run.databaseId} ; ${run.createdAt}`);
    previousId = run.databaseId;
    if (index < plan.length - 1) await sleep(SPACING);
  }
}

// Un journal neuf, écrit avant tout lancement : si celui du rang 1 échoue,
// `beforeRunId` dit quelles exécutions le précèdent.
function newJournal(journalPath: string, { path, digest }: GivenKit, benchCommit: string, rehearsal?: string): Journal {
  const journal: Journal = {
    format: JOURNAL_FORMAT,
    kit: { path, digest },
    ...(rehearsal === undefined ? {} : { rehearsal }),
    benchCommit,
    spacingMs: SPACING,
    beforeRunId: latestDispatch(rehearsal)?.databaseId ?? null,
    launches: [],
  };
  writeJournal(journalPath, journal);
  return journal;
}

async function launch(kitPath: string, benchCommit: string, journalArg: string): Promise<void> {
  const journalPath = checkJournalPath(journalArg);
  if (existsSync(journalPath)) fail(`${journalPath} exists: a journal is never overwritten. ${resumeHint(journalPath)}`);
  const { kit, plan } = prerequisites(kitPath, benchCommit);
  const journal = newJournal(journalPath, kit, benchCommit);
  await launchFrom(journalPath, journal, plan, 0, journal.beforeRunId);
}

// Mode à blanc : les prérequis de `launch`, puis les lancements et la
// commande exacte de chacun. Ni lancement, ni journal.
function plan(kitPath: string, benchCommit: string): void {
  const { kit, plan: launches } = prerequisites(kitPath, benchCommit);
  for (const { rank, launch, candidate } of launches) console.log(`${rank} ; ${launch} ; ${candidate === "" ? "(reference)" : candidate} ; gh ${dispatchArgs(candidate).join(" ")}`);
  console.log(`${launches.length} launches of ${kit.path} (${kit.digest}).`);
  console.log(`Prerequisites met at ${benchCommit}: nothing launched, nothing written.`);
}

// Répétition : un seul lancement, de diagnostic, sur une branche. Le candidat
// passe par l'entrée `candidate`, comme vingt des vingt-cinq lancements.
async function rehearse(branch: string, journalArg: string): Promise<void> {
  if (/^(?:refs\/)?(?:heads\/)?(?:main|HEAD)$/.test(branch)) fail(`Refused: a rehearsal runs on a branch, never on main: ${branch}`);
  const journalPath = checkJournalPath(journalArg);
  if (existsSync(journalPath)) fail(`${journalPath} exists: a journal is never overwritten. ${REHEARSAL_HINT}`);
  const benchCommit = git(["rev-parse", "HEAD"]);
  checkTree(benchCommit, branch);
  const kit = readKit(KIT_CAMPAIGN_PATH);
  const first = checkedPlan(kit).find(({ candidate }) => candidate !== "");
  if (first === undefined) fail(`Refused: ${kit.path} launches no candidate`);
  checkNothingRuns(new Set());
  const journal = newJournal(journalPath, kit, benchCommit, branch);
  await launchFrom(journalPath, journal, [first], 0, journal.beforeRunId);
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
  if (journal.rehearsal !== undefined) fail(`Nothing launched: ${journalPath} is the journal of a rehearsal on ${journal.rehearsal}. ${REHEARSAL_HINT}`);
  const kit = journalKit(journalPath, journal);
  // Les 100 dernières exécutions lancées à la main sur main : plus que la campagne.
  const point = resumePoint(journal, dispatchRuns(100));
  if (!point.ok) fail(`Nothing launched: ${point.reason}. Check the runs of ${MEASURES_WORKFLOW} in Actions before going on.`);
  const ours = new Set(journal.launches.flatMap(({ databaseId }) => (databaseId === null ? [] : [databaseId])));
  if (point.resolved !== undefined) ours.add(point.resolved.run.databaseId);
  const { plan } = prerequisites(kit.path, journal.benchCommit, ours);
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
  const kit = journalKit(journalPath, journal);
  const refusal = startsRefusal(journal.launches.length, journal.rehearsal === undefined ? kit.campaign.phaseD.length : 1, partial);
  if (refusal !== null) fail(`Nothing written: ${refusal}`);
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
  for (const { rank, startedAt, previousRank, previousStartedAt } of startsOutOfOrder(journal.launches)) console.log(`Out of order: launch ${rank} started at ${startedAt}, not after launch ${previousRank} (${previousStartedAt})`);
}

const USAGE = "Usage: node scripts/launch-phase-d.ts plan --kit <kit> <benchCommit> | launch --kit <kit> <benchCommit> <journal.json> | resume <journal.json> | starts [--partial] <journal.json> | rehearse <branch> <journal.json>";

function commandLine() {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { kit: { type: "string" }, partial: { type: "boolean" } } });
    const [command, ...args] = positionals;
    return { command, args, ...values };
  } catch (error) {
    return fail(`${(error as Error).message}\n${USAGE}`);
  }
}

const { command, args, kit, partial } = commandLine();
const withKit = command === "plan" || command === "launch";
if (withKit && kit === undefined) fail(`Name the kit: ${KIT_OPTIONS}\n${USAGE}`);
if ((kit !== undefined && !withKit) || (partial === true && command !== "starts")) fail(USAGE);
try {
  if (command === "launch" && args.length === 2) await launch(kit!, args[0]!, args[1]!);
  else if (command === "resume" && args.length === 1) await resume(args[0]!);
  else if (command === "starts" && args.length === 1) starts(args[0]!, partial === true);
  else if (command === "plan" && args.length === 1) plan(kit!, args[0]!);
  else if (command === "rehearse" && args.length === 2) await rehearse(args[0]!, args[1]!);
  else fail(USAGE);
} catch (error) {
  // Un kit mal formé, refusé par score/kit-campaign.ts.
  if (error instanceof ScoreError) fail(`Refused: ${error.message}`);
  if (!(error instanceof CallFailed)) throw error;
  // Arrêt propre : le journal est déjà écrit, l'entrée en cours comprise.
  const hint = command === "launch" || command === "resume" ? `\n${resumeHint(resolve(args.at(-1)!))}` : command === "rehearse" ? `\n${REHEARSAL_HINT}` : "";
  fail(`Stopped: ${error.message}${hint}`);
}
