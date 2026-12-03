// Démonstration d'une campagne (spec de l'étape 5, « `migrabench report` »,
// #203). Le candidat d'essai n'est jamais compté (ADR 0010) : le critère de
// fin de l'étape se prouve sur une campagne de démonstration, avec les
// mesures de diagnostic du candidat d'essai faites au commit de la campagne.
//
// Un fichier versionné de results/demonstrations/ cite ces mesures, chacune
// avec son exécution de CI, son artefact et les empreintes de ses deux
// fichiers ; les mesures elles-mêmes sont copiées octet pour octet sous
// results/demonstrations/<measureId>/. Le score les recontrôle toutes, refuse
// d'en laisser une de côté (on ne choisit pas sa mesure), puis les présente au
// profil d'outil comme une configuration : N mesures du même candidat, jamais
// N runs d'un outil. Le verdict de l'hypothèse refuse toujours de trancher sur
// elle (score/hypothesis.ts, DemonstrationRefusal).
//
// Fonctions pures, sur des fichiers déjà lus.
import { dirname } from "node:path";
import { cited, sha256 } from "../shared/digest.ts";
import type { Campaign } from "./campaign-file.ts";
import { type Configuration, CONFIGURATION_FORMAT, type ConfigurationRun } from "./configuration.ts";
import { ciRunId, ScoreError, type ScoreInput, type ScoreMeasure } from "./input.ts";
import { benchCommit } from "./profile.ts";

export const DEMONSTRATION_FORMAT = "demonstration/1";
export const DEMONSTRATIONS = "results/demonstrations";
export const TRIAL_CANDIDATES = "fixtures/trial-candidates/";
// Cadrage affiché d'une démonstration : le prompt du candidat d'essai n'est
// pas figé (ADR 0010).
export const DEMONSTRATION_FRAMING = "trial";

export interface DemonstrationFile {
  format: typeof DEMONSTRATION_FORMAT;
  id: string;
  label: string;
  tool: string;
  // Fichier de campagne, sous results/campaigns/.
  campaign: string;
  // Le candidat d'essai mesuré, sous fixtures/trial-candidates/.
  candidate: string;
  measures: DemonstrationMeasureRef[];
}

export interface DemonstrationMeasureRef {
  // Dossier de la mesure, sous results/demonstrations/.
  measure: string;
  ciRun: number;
  artifact: string;
  measureDigest: string;
  oracleDigest: string;
}

// Une mesure versionnée de results/demonstrations/ : les textes de ses deux
// fichiers, dont les empreintes se recontrôlent.
export interface DemonstrationMeasureText {
  path: string;
  measure: string;
  oracle: string;
}

export function checkDemonstration(file: DemonstrationFile, campaign: { path: string; campaign: Campaign }, versioned: readonly DemonstrationMeasureText[]): Configuration {
  if (file.format !== DEMONSTRATION_FORMAT) throw new ScoreError(`A demonstration file is in format ${String(file.format)}, where ${DEMONSTRATION_FORMAT} is expected`);
  if (file.campaign !== campaign.path) throw new ScoreError(`The demonstration names campaign ${file.campaign}, where ${campaign.path} is given`);
  if (campaign.campaign.file.demonstration !== true) throw new ScoreError(`Campaign ${campaign.path} is not a demonstration campaign: a demonstration only goes with one`);
  if (!file.candidate.startsWith(TRIAL_CANDIDATES) || file.candidate.split("/").includes("..")) throw new ScoreError(`Candidate ${file.candidate} is not a trial candidate of ${TRIAL_CANDIDATES}`);
  const commit = campaign.campaign.file.benchCommit;
  const byPath = new Map(versioned.map((entry) => [entry.path, entry]));
  const seen = new Set<string>();

  const runs = file.measures.map((ref): ConfigurationRun => {
    if (seen.has(ref.measure)) throw new ScoreError(`The demonstration cites ${ref.measure} twice`);
    seen.add(ref.measure);
    const found = byPath.get(ref.measure);
    if (found === undefined || !ref.measure.startsWith(`${DEMONSTRATIONS}/`)) throw new ScoreError(`The demonstration cites ${ref.measure}, which is not a versioned demonstration measure`);
    checkDigest(`${ref.measure}/measure.json`, ref.measureDigest, found.measure);
    checkDigest(`${ref.measure}/oracle.json`, ref.oracleDigest, found.oracle);
    const input: ScoreInput = { measure: JSON.parse(found.measure) as ScoreMeasure, oracle: JSON.parse(found.oracle) as NonNullable<ScoreInput["oracle"]> };
    const { measure } = input;
    if (ref.measure.split("/").at(-1) !== measure.measureId) throw new ScoreError(`Measure ${measure.measureId} is versioned in ${ref.measure}: a measure lives in the folder of its measureId`);
    if (measure.counted) throw new ScoreError(`Measure ${measure.measureId} is counted: a trial candidate is never counted (ADR 0010)`);
    if (measure.candidate.path !== file.candidate) throw new ScoreError(`Measure ${measure.measureId} is a measure of ${measure.candidate.path}, where the demonstration names ${file.candidate}`);
    const runId = ciRunId(measure);
    if (runId !== String(ref.ciRun)) throw new ScoreError(`Measure ${measure.measureId} comes from CI run ${String(runId)}, where the demonstration cites ${ref.ciRun}`);
    if (measure.environment["worktree"] !== "clean") throw new ScoreError(`Measure ${measure.measureId} has worktree ${String(measure.environment["worktree"])}`);
    if (benchCommit(measure) !== commit) throw new ScoreError(`Measure ${measure.measureId} has bench commit ${benchCommit(measure)}, where the campaign has ${commit}`);
    return { candidate: file.candidate, measure: ref.measure, input, remeasured: [] };
  });
  if (runs.length === 0) throw new ScoreError("The demonstration cites no measure");

  // Toute mesure versionnée du candidat à ce commit est citée : sinon la
  // démonstration choisirait ses mesures.
  for (const entry of versioned) {
    if (seen.has(entry.path)) continue;
    const measure = JSON.parse(entry.measure) as ScoreMeasure;
    if (measure.candidate.path === file.candidate && benchCommit(measure) === commit) throw new ScoreError(`The demonstration leaves out ${entry.path}, a measure of its candidate at its commit`);
  }

  return {
    file: { format: CONFIGURATION_FORMAT, id: file.id, tool: file.tool, framing: DEMONSTRATION_FRAMING, campaign: file.campaign, directory: dirname(file.candidate), runs: [file.candidate] },
    campaignPath: campaign.path,
    campaign: campaign.campaign,
    runs,
  };
}

function checkDigest(path: string, digest: string, text: string): void {
  const actual = cited(sha256(text));
  if (actual !== digest) throw new ScoreError(`The demonstration cites ${path} with digest ${digest}, where the file has ${actual}`);
}

// Ce que le journal de l'agent dit du candidat d'essai (provenance/
// session.jsonl, flux `stream-json` de Claude Code) : la version de l'outil
// et le modèle (ligne `system` `init`), et le début du lancement (premier
// horodatage). La page publique nomme ainsi l'outil et la date sans les
// recopier à la main (#203).
export interface TrialSession {
  toolVersion?: string;
  model?: string;
  startedAt: string;
}

export function trialSession(journal: string): TrialSession {
  const lines = journal
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  const init = lines.find((line) => line["type"] === "system" && line["subtype"] === "init");
  if (init === undefined) throw new ScoreError("The session of the trial candidate has no init line");
  const startedAt = lines.map((line) => line["timestamp"]).find((value): value is string => typeof value === "string");
  if (startedAt === undefined) throw new ScoreError("The session of the trial candidate has no timestamp");
  const text = (value: unknown) => (typeof value === "string" ? value : undefined);
  const toolVersion = text(init["claude_code_version"]);
  const model = text(init["model"]);
  return { ...(toolVersion === undefined ? {} : { toolVersion }), ...(model === undefined ? {} : { model }), startedAt };
}
