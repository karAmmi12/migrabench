// Fichier versionné d'une campagne (spec de l'étape 5, « Campagne et relevés
// bruités », ADR 0011, #200 ; revue de conception validée par Karim le 03/12,
// points A1 à A4). Un fichier de results/campaigns/ liste les mesures
// comptées de la campagne : un commit du banc, un étalonnage, et toutes les
// mesures comptées du candidat de référence à ce commit, dont exactement cinq
// terminées. Le score recontrôle tout ce que le fichier déclare contre les
// mesures, et refuse une campagne incohérente plutôt que de la comparer.
//
// Fonctions pures, sur des fichiers déjà lus.
import { type CampaignReadings, campaignReadings } from "./campaign.ts";
import { CRITERIA_TABLE, type CriteriaTable } from "./criteria.ts";
import { ScoreError, type ScoreInput } from "./input.ts";
import { benchCommit, calibration, campaignDifferences, checkReferences, REFERENCE_CANDIDATE } from "./profile.ts";
import { TRAPS, type TrapsFile } from "./traps.ts";

export const CAMPAIGN_FORMAT = "campaign/1";

// Nombre de mesures du candidat de référence d'une campagne (ADR 0011).
export const CAMPAIGN_REFERENCES = 5;

export interface CampaignFile {
  format: typeof CAMPAIGN_FORMAT;
  benchCommit: string;
  calibration: { file: string; digest: string };
  // Dossiers des mesures de référence, sous results/counted/.
  references: string[];
  // Mesures invalides du candidat de référence, remesurées : comptées à
  // part, jamais retirées (point A2).
  remeasured: { measure: string; reason: string }[];
}

// Une mesure versionnée, avec son dossier.
export interface VersionedMeasure {
  path: string;
  input: ScoreInput;
}

export interface Campaign {
  file: CampaignFile;
  references: ScoreInput[];
  remeasured: CampaignFile["remeasured"];
  readings: CampaignReadings;
}

// Contrôle une campagne contre les mesures versionnées. `versioned` porte au
// moins toutes les mesures comptées du candidat de référence du dépôt : une
// mesure de son commit qu'elle ne liste pas la fait refuser (point A2).
export function checkCampaign(file: CampaignFile, versioned: readonly VersionedMeasure[], table: CriteriaTable = CRITERIA_TABLE, traps: TrapsFile = TRAPS): Campaign {
  if (file.format !== CAMPAIGN_FORMAT) throw new ScoreError(`A campaign file is in format ${String(file.format)}, where ${CAMPAIGN_FORMAT} is expected`);
  const byPath = new Map(versioned.map((entry) => [entry.path, entry.input]));
  const find = (path: string) => {
    const found = byPath.get(path);
    if (found === undefined) throw new ScoreError(`The campaign cites ${path}, which is not a versioned measure`);
    return found;
  };
  const references = file.references.map(find);
  const remeasured = file.remeasured.map(({ measure }) => find(measure));

  const listed = [...references, ...remeasured];
  const first = listed[0];
  if (first === undefined) throw new ScoreError("The campaign lists no measure");
  for (const { measure } of listed) {
    if (!measure.counted) throw new ScoreError(`Measure ${measure.measureId} of the campaign is not counted`);
    if (measure.environment["worktree"] !== "clean") throw new ScoreError(`Measure ${measure.measureId} of the campaign has worktree ${String(measure.environment["worktree"])}`);
    if (measure.candidate.path !== REFERENCE_CANDIDATE) throw new ScoreError(`Measure ${measure.measureId} is cited as a reference and is not a measure of ${REFERENCE_CANDIDATE}`);
    if (benchCommit(measure) !== file.benchCommit) throw new ScoreError(`Measure ${measure.measureId} has bench commit ${benchCommit(measure)}, where the campaign declares ${file.benchCommit}`);
    const cited = calibration(measure) as { file?: unknown; digest?: unknown } | null;
    if (cited?.digest !== file.calibration.digest || cited.file !== file.calibration.file) {
      throw new ScoreError(`Measure ${measure.measureId} cites calibration ${String(cited?.file)} ${String(cited?.digest)}, where the campaign declares ${file.calibration.file} ${file.calibration.digest}`);
    }
    const differences = campaignDifferences(first.measure, measure);
    if (differences.length > 0) throw new ScoreError(`Measure ${measure.measureId} is not of the campaign of ${first.measure.measureId}: ${differences.join(", ")}`);
  }

  for (const { measure } of remeasured) {
    if (measure.verdict.category !== "invalid") throw new ScoreError(`Measure ${measure.measureId} is listed as remeasured and is not invalid (${measure.verdict.category}): only an invalid measure is remeasured`);
  }
  const cited = new Set([...file.references, ...file.remeasured.map(({ measure }) => measure)]);
  for (const { path, input } of versioned) {
    const { measure } = input;
    if (measure.counted && measure.candidate.path === REFERENCE_CANDIDATE && measure.environment["benchCommit"] === file.benchCommit && !cited.has(path)) {
      throw new ScoreError(`The campaign leaves out ${path}, a counted reference measure of its commit`);
    }
  }
  if (references.length !== CAMPAIGN_REFERENCES) throw new ScoreError(`The campaign lists ${references.length} reference measures, where a campaign has ${CAMPAIGN_REFERENCES}`);
  checkReferences(references, table, traps);
  return { file, references, remeasured: file.remeasured, readings: campaignReadings(references) };
}
