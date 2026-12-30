// Une campagne cadrée de répétition, entière, sur un clone jetable (#316,
// revue de conception, partie C, validée par Karim le 30/12). Rien de ce
// qu'elle écrit n'entre dans ce dépôt, et aucune de ses valeurs n'est un
// résultat : ses mesures cadrées sont celles des runs sans cadrage.
//
// Le clone est remis à BASE : le kit de cadrage réel et les runs de contrôle y
// sont, aucun run cadré compté n'y est encore. Le test ne dépend donc pas de
// ce que main reçoit ensuite. Le code qui le lit est celui de l'arbre de
// travail.
//
// Fichiers copiés de vrais fichiers, et leurs champs changés : CHANGED.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ReportFile } from "../../report/load.ts";
import { ADMITTED_FIXES, AS_IS_CAMPAIGN, G1 } from "../../scripts/score-allowlist.ts";
import type { CampaignFile } from "../../score/campaign-file.ts";
import { framingKitOf } from "../../score/configuration.ts";
import { framingFiles } from "../../score/configuration-git.ts";
import { FROZEN_PATHS, REFROZEN_DATABASES } from "../../score/freeze.ts";
import { freezeHistory, measureFileDigests } from "../../score/freeze-git.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";
import { FOUR_CONFIGURATIONS, TEST_ORDER, testKit } from "./test-order.ts";

export const BASE = "012732af13ca3cca372a967cad06bcb8b074bb38";
export const REHEARSAL = "results/campaigns/20270104-rehearsal-framed.json";
export const REFUSED_READING = "results/conditions/claude-code-with-framing/20261229T133503Z";
export const KIT_CAMPAIGN = "prompts/framing/campaign.json";

export const CHANGED = {
  "agent-run.json (runs de contrôle cadrés)": ["mode : counted", "configuration", "run", "ceilingMs : celui du kit", "conditions.digest : recalculée"],
  "conditions.json (les mêmes, et le relevé refusé)": ["configuration", "launch (runs)", "ceilingMs : trouvé, à la valeur attendue (runs)"],
  "measure.json (mesures de décembre)": ["measureId", "environment.benchCommit", "environment.limits.calibration : file et digest", "originMain", "candidate.path (configurations cadrées)"],
  "evidence.json (mesures de décembre)": ["non copié : son texte est lié à l'identifiant de sa mesure (report/wording.ts)"],
  "résultat d'étalonnage de décembre": ["environment.benchCommit", "environment.ciRun"],
  "relevé des exécutions d'étalonnage": ["runs : l'exécution 241 telle quelle, pour ancre, puis l'exécution 239 avec id, run_number, head_sha et dates changés", "takenAt"],
  "fichier de la campagne AS-IS": ["champs du second gel ajoutés", "benchCommit, calibration, calibrationRuns, references", "notes retiré"],
} as const;

type Json = Record<string, any>;
const SOURCES = {
  "claude-code-with-framing": { plain: "claude-code-without-framing", control: "fixtures/control-runs/claude-code-framed/20261229T141916Z" },
  "antigravity-cli-with-framing": { plain: "antigravity-cli-without-framing", control: "fixtures/control-runs/antigravity-cli-flash-lite-framed/20261229T144257Z" },
} as const;
export const FRAMED = Object.keys(SOURCES) as (keyof typeof SOURCES)[];
const RANKS = [1, 2, 3, 4, 5];

export interface FramedCampaign {
  root: string;
  secondFreeze: string;
  benchCommit: string;
  head: string;
  report: ReportFile;
  commit: (message: string) => string;
  write: (path: string, value: unknown) => void;
  read: (path: string) => Json;
  reset: () => void;
}

export function framedCampaign(root: string): FramedCampaign {
  execFileSync("git", ["clone", "--quiet", "--no-checkout", ROOT, root]);
  let minutes = 0;
  // Des dates fixes, croissantes, après les vraies.
  const git = (...args: string[]) => {
    const date = new Date(Date.UTC(2027, 0, 2, 8, minutes)).toISOString();
    return execFileSync("git", ["-C", root, "-c", "user.name=bench", "-c", "user.email=bench@example.invalid", ...args], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).trim();
  };
  const commit = (message: string) => {
    minutes += 10;
    git("add", "-A");
    git("commit", "--quiet", "-m", message);
    return git("rev-parse", "HEAD");
  };
  const text = (path: string) => readFileSync(join(root, path), "utf8");
  const read = (path: string) => JSON.parse(text(path)) as Json;
  const write = (path: string, value: unknown) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`);
  };
  const digest = (path: string) => cited(sha256(text(path)));
  git("checkout", "--quiet", "--detach", BASE);
  const configurationFile = (id: string) => `results/configurations/${id}.json`;

  // G2 : l'ordre et la VM, les deux configurations cadrées sans run.
  const framingKit = framingKitOf(framingFiles(root));
  write(KIT_CAMPAIGN, testKit());
  for (const id of FRAMED) {
    const { campaign: _, ...plain } = read(configurationFile(SOURCES[id].plain));
    write(configurationFile(id), { ...plain, id, framing: "with-framing", directory: `candidates/${id}`, framingKit, runs: [], substituted: [], interruptions: [] });
  }
  const secondFreeze = commit("second freeze");

  // Un relevé de conditions refusé, puis les dix runs, un commit chacun.
  write(`${REFUSED_READING}/conditions.json`, { ...read("fixtures/control-runs/claude-code-framed/conditions/20261229T133503Z/conditions.json"), configuration: "claude-code-with-framing" });
  commit("refused reading of conditions");
  for (const rank of RANKS) {
    for (const id of FRAMED) {
      const run = `candidates/${id}/run-0${rank}`;
      cpSync(join(root, SOURCES[id].control), join(root, run), { recursive: true });
      const conditions = read(`${run}/provenance/conditions.json`);
      Object.assign(conditions, { configuration: id, launch: `run-0${rank}` });
      const ceiling = (conditions["conditions"] as Json[]).find(({ name }) => name === "ceilingMs") as Json;
      ceiling["found"] = ceiling["expected"];
      write(`${run}/provenance/conditions.json`, conditions);
      const record = read(`${run}/provenance/agent-run.json`);
      Object.assign(record, { mode: "counted", configuration: id, run: `run-0${rank}`, ceilingMs: testKit().ceilingMs });
      record["conditions"].digest = digest(`${run}/provenance/conditions.json`);
      write(`${run}/provenance/agent-run.json`, record);
      const file = read(configurationFile(id));
      write(configurationFile(id), { ...file, runs: [...(file["runs"] as string[]), run] });
      commit(`run ${rank} of ${id}`);
    }
  }

  // L'étalonnage, à la tête d'après les runs, puis son résultat versionné.
  const asIs = JSON.parse(text(AS_IS_CAMPAIGN)) as CampaignFile;
  const calibrated = git("rev-parse", "HEAD");
  const calibrationFile = "results/calibration/20270102T120000Z-rehearsal.json";
  const calibration = read(asIs.calibration.file);
  const calibrationRun = { runId: "90000000242", attempt: 1 };
  Object.assign(calibration["environment"], { benchCommit: calibrated, ciRun: { ...calibration["environment"].ciRun, ...calibrationRun } });
  write(calibrationFile, calibration);
  const benchCommit = commit("calibration");

  // Les 25 mesures au même commit, dans l'ordre du kit.
  const december = readdirSync(join(root, "results/counted")).map((name) => `results/counted/${name}`).filter((path) => path.includes("-fcd6236-"));
  const ofDecember = (configuration: string, rank: number) => december.find((path) => path.includes(`-${configuration}-run-0${rank}-candidate-`)) as string;
  const references: string[] = [];
  const measures: string[] = [];
  for (const [index, entry] of TEST_ORDER.entries()) {
    const id = "reference" in entry ? undefined : entry.configuration;
    const source = "reference" in entry ? (asIs.references[entry.reference - 1] as string) : ofDecember(id! in SOURCES ? SOURCES[id as keyof typeof SOURCES].plain : id!, entry.rank);
    const name = "reference" in entry ? `reference-${entry.reference}` : `${id}-run-0${entry.rank}`;
    const measureId = `20270103T${String(index).padStart(2, "0")}0000Z-${benchCommit.slice(0, 7)}-${name}`;
    const path = `results/counted/${measureId}`;
    const measure = read(`${source}/measure.json`);
    measure["measureId"] = measureId;
    measure["originMain"] = benchCommit;
    measure["environment"].benchCommit = benchCommit;
    Object.assign(measure["environment"].limits.calibration, { file: calibrationFile, digest: digest(calibrationFile) });
    if (id !== undefined) measure["candidate"].path = `candidates/${id}/run-0${"rank" in entry ? entry.rank : 0}/candidate`;
    write(`${path}/measure.json`, measure);
    cpSync(join(root, source, "oracle.json"), join(root, path, "oracle.json"));
    if (id === undefined) references.push(path);
    measures.push(path);
  }

  // Le relevé des exécutions d'étalonnage depuis G2 : l'ancre, puis la seule.
  const snapshot = read(asIs.calibrationRuns!.snapshot.file);
  const numbered = (run: number) => structuredClone((snapshot["runs"] as Json[]).find(({ run_number }) => run_number === run)) as Json;
  const at = "2027-01-02T12:00:00Z";
  const own = { ...numbered(239), id: Number(calibrationRun.runId), run_number: 242, head_sha: calibrated, created_at: at };
  (own as Json)["attempts"][0].run_started_at = at;
  const snapshotFile = REHEARSAL.replace(/\.json$/, ".calibration-runs.json");
  write(snapshotFile, { ...snapshot, takenAt: "2027-01-03T12:00:00.000Z", runs: [numbered(241), own] });

  // Le fichier de campagne et le champ `campaign` des configurations cadrées.
  const admitted: string[] = ADMITTED_FIXES.map(({ commit: fix }) => fix);
  const databases: readonly string[] = REFROZEN_DATABASES;
  const betweenFreezes = freezeHistory(root)
    .changes(G1, secondFreeze, FROZEN_PATHS)
    .map(({ commit: change, files }) => ({ commit: change, files: files.filter((file) => !databases.includes(file)) }))
    .filter(({ commit: change, files }) => files.length > 0 && !admitted.includes(change))
    .map(({ commit: change, files }) => ({ commit: change, pr: Number(/#(\d+)/.exec(git("show", "-s", "--format=%s", change))?.[1]), files, reason: "rehearsal" }));
  const { notes: _, ...kept } = asIs as CampaignFile & { notes?: unknown };
  const configurations = FOUR_CONFIGURATIONS.map(({ id }) => configurationFile(id));
  write(REHEARSAL, {
    ...kept,
    benchCommit,
    secondFreeze,
    betweenFreezes,
    configurations,
    kitCampaign: KIT_CAMPAIGN,
    previousCampaign: { file: AS_IS_CAMPAIGN, digest: digest(AS_IS_CAMPAIGN) },
    refusedConditions: [REFUSED_READING],
    calibration: { file: calibrationFile, digest: digest(calibrationFile) },
    references,
    measures: measures.map((path) => ({ path, files: measureFileDigests(root, path) })),
    calibrationRuns: {
      snapshot: { file: snapshotFile, digest: digest(snapshotFile) },
      attempts: [{ ...calibrationRun, runNumber: 242, headSha: calibrated, event: "workflow_dispatch", conclusion: "success", status: "retained" }],
    },
  });
  for (const id of FRAMED) write(configurationFile(id), { ...read(configurationFile(id)), campaign: REHEARSAL });
  const head = commit("campaign");
  return {
    root,
    secondFreeze,
    benchCommit,
    head,
    report: { format: "report/1", campaign: REHEARSAL, demonstrations: [], configurations, statements: "none" },
    commit,
    write,
    read,
    reset: () => void git("reset", "--quiet", "--hard", head),
  };
}
