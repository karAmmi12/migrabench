// Configuration d'un outil (spec de l'étape 5, « Profil d'outil et
// hypothèse », ADR 0011 ; revue de conception de #202, validée par Karim le
// 03/12, points A1 et A2). Un fichier versionné de results/configurations/
// nomme l'outil, le cadrage et la campagne, et liste chaque run lancé : N est
// le nombre de runs listés, jamais le nombre de mesures trouvées. Un run
// qu'on oublierait de lister disparaîtrait du dénominateur : le score refuse
// une configuration qui omet un dossier de son répertoire de runs.
//
// Un run est représenté par la première mesure comptée non invalide de son
// candidat dans la campagne ; les mesures invalides qui la précèdent sont
// comptées à part, comme remesures dues au banc. Une seconde mesure non
// invalide permettrait de choisir sa mesure : refusée.
//
// Fonctions pures, sur des fichiers déjà lus.
import type { Campaign, VersionedMeasure } from "./campaign-file.ts";
import { ScoreError, type ScoreInput } from "./input.ts";
import { benchCommit } from "./profile.ts";

export const CONFIGURATION_FORMAT = "configuration/1";
export const CANDIDATES = "candidates/";

// Chemin relatif de `segments` noms, sans `.` ni `..` ni segment vide.
function isPlainPath(path: string, segments: number): boolean {
  const parts = path.split("/");
  return parts.length === segments && parts.every((part) => part !== "" && part !== "." && part !== "..");
}

export interface ConfigurationFile {
  format: typeof CONFIGURATION_FORMAT;
  // Identifiant cité par la déclaration des indicateurs (score/hypothesis.json).
  id: string;
  tool: string;
  framing: string;
  // Fichier de campagne, sous results/campaigns/.
  campaign: string;
  // Répertoire des runs, sous candidates/ : chacun de ses dossiers est un run.
  directory: string;
  // Chemins des candidats, un par run lancé.
  runs: string[];
}

export interface ConfigurationRun {
  candidate: string;
  // Dossier de la mesure qui représente le run, sous results/counted/.
  measure: string;
  input: ScoreInput;
  // Mesures invalides du run, remesurées : comptées à part, jamais retirées.
  remeasured: { measure: string; reason: string }[];
}

export interface Configuration {
  file: ConfigurationFile;
  campaignPath: string;
  campaign: Campaign;
  runs: ConfigurationRun[];
}

// Contrôle une configuration contre sa campagne, les mesures comptées
// versionnées et les dossiers de son répertoire de runs (`candidateDirs`,
// lus par l'appelant).
export function checkConfiguration(file: ConfigurationFile, campaign: { path: string; campaign: Campaign }, versioned: readonly VersionedMeasure[], candidateDirs: readonly string[]): Configuration {
  if (file.format !== CONFIGURATION_FORMAT) throw new ScoreError(`A configuration file is in format ${String(file.format)}, where ${CONFIGURATION_FORMAT} is expected`);
  if (file.campaign !== campaign.path) throw new ScoreError(`The configuration names campaign ${file.campaign}, where ${campaign.path} is given`);
  // Le répertoire est un dossier de candidates/ : un run rangé ailleurs ne
  // compte jamais pour un outil (revue de spec de #202).
  if (!isPlainPath(file.directory, 2) || !file.directory.startsWith(CANDIDATES)) throw new ScoreError(`Directory ${file.directory} is not a folder of ${CANDIDATES}`);
  const prefix = `${file.directory}/`;
  const twice = file.runs.find((run, index) => file.runs.indexOf(run) !== index);
  if (twice !== undefined) throw new ScoreError(`The configuration lists run ${twice} twice`);
  for (const run of file.runs) {
    if (!run.startsWith(prefix) || !isPlainPath(run, 3)) throw new ScoreError(`Run ${run} is not inside ${file.directory}`);
    if (!candidateDirs.includes(run)) throw new ScoreError(`Run ${run} is not a directory of ${file.directory}`);
  }
  const omitted = candidateDirs.filter((dir) => !file.runs.includes(dir));
  if (omitted.length > 0) throw new ScoreError(`The configuration leaves out ${omitted.join(", ")}`);

  const commit = campaign.campaign.file.benchCommit;
  const runs = file.runs.map((candidate): ConfigurationRun => {
    const measures = versioned
      .filter(({ input }) => input.measure.candidate.path === candidate && benchCommit(input.measure) === commit)
      .toSorted((a, b) => a.input.measure.measureId.localeCompare(b.input.measure.measureId));
    if (measures.length === 0) throw new ScoreError(`Run ${candidate} has no counted measure in the campaign`);
    for (const { input } of measures) {
      if (!input.measure.counted) throw new ScoreError(`Measure ${input.measure.measureId} of run ${candidate} is not counted`);
    }
    const valid = measures.filter(({ input }) => input.measure.verdict.category !== "invalid");
    if (valid.length > 1) throw new ScoreError(`Run ${candidate} has ${valid.length} measures that are not invalid in the campaign`);
    const chosen = valid[0];
    if (chosen === undefined) throw new ScoreError(`Run ${candidate} has only invalid measures in the campaign`);
    // Une mesure invalide après la mesure retenue serait une remesure sans cause.
    const later = measures.filter(({ input }) => input.measure.measureId > chosen.input.measure.measureId);
    if (later.length > 0) throw new ScoreError(`Run ${candidate} has measures after ${chosen.input.measure.measureId}: ${later.map(({ path }) => path).join(", ")}`);
    const remeasured = measures.filter((entry) => entry !== chosen).map(({ path, input }) => ({ measure: path, reason: input.measure.verdict.reason }));
    return { candidate, measure: chosen.path, input: chosen.input, remeasured };
  });
  return { file, campaignPath: campaign.path, campaign: campaign.campaign, runs };
}
