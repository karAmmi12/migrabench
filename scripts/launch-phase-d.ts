// Lanceur des 15 mesures de la phase D (#239, étape 3 ; #293), lancé par
// Karim depuis un arbre propre au commit du banc (décision 3 du 10/12).
//
//   node scripts/launch-phase-d.ts launch <benchCommit> <journal.json>
//     Dans l'ordre du kit, lance chaque mesure (`gh workflow run measures.yml
//     --ref main`, avec `-f candidate=…` pour un run), relit l'exécution créée,
//     s'arrête net si elle n'est pas sur le commit du banc ou si aucune
//     nouvelle exécution n'apparaît, écrit la ligne au journal, puis attend
//     65 s. Refuse avant le premier lancement : journal déjà présent, HEAD ou
//     origin/main autre que le commit du banc, candidat refusé par la
//     validation du workflow, exécution de « Mesures » en cours.
//
//   node scripts/launch-phase-d.ts starts <journal.json>
//     Après les exécutions (relances comprises), remplit `attempts` : pour
//     chaque tentative, la création et le démarrage réel du job
//     `measures / reference`, lus sur l'API. Refuse sans rien écrire tant
//     qu'un de ces jobs n'a pas démarré.
//
// `gh` est appelé sans shell. Aucune valeur n'est interpolée dans une commande.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { checkKitCampaign, KIT_CAMPAIGN_PATH } from "../score/kit-campaign.ts";
import { ROOT } from "../shared/root.ts";
import { checkCandidateInput } from "./candidate-input.ts";
import { attemptStart, createdRunProblems, type CreatedRun, dispatchArgs, type Journal, type Json, type Launch, launchPlan, launchStarts, MEASURES_WORKFLOW, JOURNAL_FORMAT, runAttempts, SPACING_MS } from "./phase-d-launches.ts";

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

const gh = (args: string[]): string => execFileSync("gh", args, { cwd: ROOT, encoding: "utf8" });
const git = (args: string[]): string => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function writeJournal(path: string, journal: Journal): void {
  writeFileSync(`${path}.partial`, `${JSON.stringify(journal, null, 2)}\n`);
  renameSync(`${path}.partial`, path);
}

// Dernière exécution de « Mesures » lancée à la main sur main : une exécution
// lancée sur une branche, ou d'un autre événement, n'en est jamais une.
function latestDispatch(): CreatedRun | undefined {
  const runs = JSON.parse(gh(["run", "list", "--workflow", MEASURES_WORKFLOW, "--event", "workflow_dispatch", "--branch", "main", "--limit", "20", "--json", "databaseId,headSha,createdAt,headBranch,event"])) as (CreatedRun & { headBranch: string; event: string })[];
  return runs
    .filter(({ headBranch, event }) => headBranch === "main" && event === "workflow_dispatch")
    .map(({ databaseId, headSha, createdAt }) => ({ databaseId, headSha, createdAt }))
    .toSorted((a, b) => b.databaseId - a.databaseId)[0];
}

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

// Prérequis d'un départ (launch, et plus tard resume et plan), tous vérifiés
// avant tout lancement : l'arbre propre au commit du banc, publié sur main ;
// les quinze candidats acceptés par la validation du workflow ; aucune
// exécution de « Mesures » en cours ou en file, de quelque événement que ce soit.
function prerequisites(benchCommit: string): Launch[] {
  if (!/^[0-9a-f]{40}$/.test(benchCommit)) fail(`The bench commit must be a full SHA: ${benchCommit}`);
  git(["fetch", "--quiet", "origin"]);
  const head = git(["rev-parse", "HEAD"]);
  const originMain = git(["rev-parse", "origin/main"]);
  if (head !== benchCommit || originMain !== benchCommit) fail(`HEAD is ${head} and origin/main ${originMain}, where the bench commit is ${benchCommit}`);
  const porcelain = git(["status", "--porcelain"]);
  if (porcelain !== "") fail(`Refused: the worktree is not clean:\n${porcelain}`);

  const kit = checkKitCampaign(JSON.parse(readFileSync(join(ROOT, KIT_CAMPAIGN_PATH), "utf8")), KIT_CAMPAIGN_PATH);
  const plan = launchPlan(kit, runsByConfiguration());
  for (const { candidate } of plan) {
    const result = checkCandidateInput(candidate, ROOT);
    if (!result.ok) fail(result.reason);
  }
  const runs = JSON.parse(gh(["run", "list", "--workflow", MEASURES_WORKFLOW, "--limit", "100", "--json", "databaseId,status"])) as { databaseId: number; status: string }[];
  const active = runs.find(({ status }) => status !== "completed");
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

async function launch(benchCommit: string, journalArg: string): Promise<void> {
  const journalPath = checkJournalPath(journalArg);
  if (existsSync(journalPath)) fail(`${journalPath} exists: a journal is never overwritten`);
  const plan = prerequisites(benchCommit);

  const journal: Journal = { format: JOURNAL_FORMAT, benchCommit, spacingMs: SPACING, launches: [] };
  let previousId = latestDispatch()?.databaseId;
  for (const [index, entry] of plan.entries()) {
    gh(dispatchArgs(entry.candidate));
    let run = latestDispatch();
    for (let poll = 0; poll < POLLS && (run === undefined || run.databaseId === previousId); poll++) {
      await sleep(POLL_MS);
      run = latestDispatch();
    }
    if (run === undefined) fail(`Launch ${entry.rank} (${entry.launch}): no run of ${MEASURES_WORKFLOW} found`);
    const problems = createdRunProblems(run, benchCommit, previousId);
    if (problems.length > 0) {
      writeJournal(journalPath, journal);
      fail(`Launch ${entry.rank} (${entry.launch}) stopped: ${problems.join("; ")}`);
    }
    journal.launches.push({ ...entry, databaseId: run.databaseId, headSha: run.headSha, createdAt: run.createdAt, attempts: [] });
    writeJournal(journalPath, journal);
    console.log(`${entry.rank} ; ${entry.launch} ; ${run.databaseId} ; ${run.createdAt}`);
    previousId = run.databaseId;
    if (index < plan.length - 1) await sleep(SPACING);
  }
}

function starts(journalPath: string): void {
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as Journal;
  const problems: string[] = [];
  for (const entry of journal.launches) {
    const attempts = runAttempts(JSON.parse(gh(["api", `repos/{owner}/{repo}/actions/runs/${entry.databaseId}`])) as Json);
    const read = Array.from({ length: attempts }, (_, index) =>
      attemptStart(index + 1, JSON.parse(gh(["api", `repos/{owner}/{repo}/actions/runs/${entry.databaseId}/attempts/${index + 1}/jobs?per_page=100`])) as Json),
    );
    const result = launchStarts(read);
    if (result.ok) entry.attempts = result.attempts;
    else problems.push(`${entry.rank} (${entry.launch}), run ${entry.databaseId}, ${result.reason}`);
  }
  if (problems.length > 0) fail(`Nothing written:\n${problems.join("\n")}`);
  writeJournal(journalPath, journal);
  for (const entry of journal.launches) for (const { attempt, jobCreatedAt, startedAt, note } of entry.attempts) console.log(`${entry.rank} ; ${entry.launch} ; ${entry.databaseId}.${attempt} ; created ${entry.createdAt} ; job created ${jobCreatedAt} ; started ${startedAt}${note === undefined ? "" : ` ; ${note}`}`);
}

const [command, ...args] = process.argv.slice(2);
if (command === "launch" && args.length === 2) await launch(args[0]!, args[1]!);
else if (command === "starts" && args.length === 1) starts(args[0]!);
else fail("Usage: node scripts/launch-phase-d.ts launch <benchCommit> <journal.json> | starts <journal.json>");
