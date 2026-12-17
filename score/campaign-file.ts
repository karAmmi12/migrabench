// Fichier versionné d'une campagne (spec de l'étape 5, « Campagne et relevés
// bruités », ADR 0011, #200 ; revue de conception validée par Karim le 03/12,
// points A1 à A4). Un fichier de results/campaigns/ liste les mesures
// comptées de la campagne : un commit du banc, un étalonnage, et toutes les
// mesures comptées du candidat de référence à ce commit, dont exactement cinq
// terminées. Le score recontrôle tout ce que le fichier déclare contre les
// mesures, et refuse une campagne incohérente plutôt que de la comparer.
//
// Il peut aussi citer la mesure Maven du legacy par son empreinte (#201) :
// l'audit des runs s'y compare. Les bases d'avis npm (des mesures) et Maven
// (de cette mesure) doivent être du même jour, sauf si le fichier porte
// `differingAuditDatabaseDates: "allowed"`. Cet indicateur n'est accepté que
// sur une campagne de démonstration (`demonstration: true`), sur les bases
// actuelles : la campagne de l'étape 6 refige les deux bases le même jour et ne
// le porte pas (décision de Karim du 03/12).
//
// `campaign/2` (spec de l'étape 6, « Les quatre phases » ; revue de
// conception de #233, points G1 à G4, validée par Karim le 04/12) porte aussi
// le commit de gel des critères, les corrections de bug admises après le gel,
// les relances de tous les lancements de son commit (références et runs) et
// les mesures abandonnées quand la phase D recommence. Le contrôle Git du gel
// est dans score/freeze.ts. `campaign/1` n'est plus lu que pour une campagne
// de démonstration.
//
// Il liste aussi toutes les exécutions d'étalonnage lancées depuis le gel,
// avec le relevé de l'API versionné à côté de lui (#249,
// score/calibration-runs.ts).
//
// Fonctions pures, sur des fichiers déjà lus.
import { cited, sha256 } from "../shared/digest.ts";
import { databaseDatesMention } from "./audit-comparison.ts";
import { type CalibrationFacts, type CalibrationRunsDeclaration, calibrationRunsPath, CAMPAIGN_PATH, type CheckedCalibrationRuns, checkCalibrationRuns } from "./calibration-runs.ts";
import { CAMPAIGN_REFERENCES, type CampaignReadings, campaignReadings } from "./campaign.ts";
import { CRITERIA_TABLE, type CriteriaTable } from "./criteria.ts";
import { ScoreError, type ScoreInput } from "./input.ts";
import { checkLegacyAudit, type LegacyAudit, type VersionedLegacyAudit } from "./legacy-audit.ts";
import { benchCommit, calibration, campaignDifferences, checkCalibrationInputs, checkReferences, REFERENCE_CANDIDATE } from "./profile.ts";
import { TRAPS, type TrapsFile } from "./traps.ts";

export const CAMPAIGN_FORMAT = "campaign/2";
export const DEMONSTRATION_CAMPAIGN_FORMAT = "campaign/1";

export interface AdmittedFix {
  commit: string;
  pr: number;
  // La correction ne s'appuie sur aucun candidat : la PR le dit.
  reason: string;
}

// Mesures d'une phase D abandonnée, à un autre commit du banc (G4).
export interface AbandonedMeasures {
  benchCommit: string;
  measures: string[];
  reason: string;
  // Commit de la correction du banc qui a fait recommencer la phase D.
  fix: string;
}

// Changement de score/ entre les deux gels (spec 07, « Le second gel » ;
// revue de conception de #310, point 6) : un commit de la lignée principale,
// sa PR, ses fichiers exacts, tous de la liste blanche.
export interface BetweenFreezesChange {
  commit: string;
  pr: number;
  files: string[];
  reason: string;
}

// Une mesure listée par son dossier et le sha256 de chacun de ses fichiers
// (revue de conception de #310, points 3 à 5).
export interface ListedMeasure {
  path: string;
  files: Record<string, string>;
}

export interface CampaignFile {
  format: typeof CAMPAIGN_FORMAT | typeof DEMONSTRATION_CAMPAIGN_FORMAT;
  // campaign/2 : commit de gel des critères, corrections admises après lui,
  // mesures abandonnées.
  criteriaFreeze?: string;
  // Second gel (spec 07, ADR 0016) : G2, et les changements de score/ entre
  // G1 et G2. Les corrections admises sont celles d'après G1, #270 et #272
  // comprises.
  secondFreeze?: string;
  betweenFreezes?: BetweenFreezesChange[];
  // Campagne dont elle reprend des configurations (l'AS-IS), à son sha256, et
  // toutes ses mesures comptées : la relecture de cette campagne n'exempte
  // que celles-ci (revue de conception de #310, point 5).
  previousCampaign?: { file: string; digest: string };
  measures?: ListedMeasure[];
  // Le kit de la campagne, sous prompts/framing/, quand elle a un second gel
  // (score/kit-campaign.ts, kitCampaignPath).
  kitCampaign?: string;
  // Les fichiers de ses configurations, quand elle a un second gel : elle en
  // reprend qui nomment une autre campagne (revue de conception de #310,
  // point 1).
  configurations?: string[];
  // Les relevés de conditions refusés de results/conditions/, tous (revue de
  // conception de #310, point 8 ; score/conditions.ts).
  refusedConditions?: string[];
  admittedFixes?: AdmittedFix[];
  abandoned?: AbandonedMeasures[];
  benchCommit: string;
  calibration: { file: string; digest: string };
  // campaign/2 (#249) : toutes les tentatives d'étalonnage depuis le gel.
  calibrationRuns?: CalibrationRunsDeclaration;
  // Dossiers des mesures de référence, sous results/counted/.
  references: string[];
  // Mesures invalides du candidat de référence, remesurées : comptées à
  // part, jamais retirées (point A2). En campaign/2, celles des runs aussi.
  remeasured: { measure: string; reason: string }[];
  // Mesure Maven du legacy (results/legacy-audit/) : son legacy-audit.json et
  // son empreinte. Absente, l'audit des runs est sans référence (#201).
  legacyAudit?: { file: string; digest: string };
  // Campagne de démonstration : aucune conclusion ne s'en tire, et elle ne
  // tranche jamais l'hypothèse (#202, point D4).
  demonstration?: true;
  differingAuditDatabaseDates?: "allowed";
}

// Une mesure versionnée, avec son dossier.
export interface VersionedMeasure {
  path: string;
  input: ScoreInput;
}

export interface CampaignInputs {
  table?: CriteriaTable;
  traps?: TrapsFile;
  // Les mesures versionnées du legacy, et l'empreinte de son pom.xml au commit
  // du banc de la campagne, que le score, sans Git, reçoit de l'appelant :
  // une mesure d'un autre legacy est refusée (#201).
  legacy?: { audits: readonly VersionedLegacyAudit[]; legacyPomSha256: string };
  // campaign/2 : le relevé des exécutions d'étalonnage, le résultat cité et
  // les faits Git (score/calibration-runs-git.ts).
  calibrationRuns?: { campaignPath: string; snapshot: { path: string; text: string }; calibrationText: string; facts: CalibrationFacts };
  // Le sha256 de chaque fichier du dossier d'une mesure versionnée : exigé
  // pour une campagne qui a un second gel, qui liste ses mesures.
  measureFiles?: (path: string) => Readonly<Record<string, string>> | undefined;
}

export interface Campaign {
  file: CampaignFile;
  references: ScoreInput[];
  remeasured: CampaignFile["remeasured"];
  readings: CampaignReadings;
  legacyAudit?: LegacyAudit;
  calibrationRuns?: CheckedCalibrationRuns;
}

// Contrôle une campagne contre les mesures versionnées. `versioned` porte au
// moins toutes les mesures comptées du candidat de référence du dépôt : une
// mesure de son commit qu'elle ne liste pas la fait refuser (point A2).
export function checkCampaign(file: CampaignFile, versioned: readonly VersionedMeasure[], { table = CRITERIA_TABLE, traps = TRAPS, legacy, calibrationRuns, measureFiles }: CampaignInputs = {}): Campaign {
  if (file.format === DEMONSTRATION_CAMPAIGN_FORMAT) {
    if (file.demonstration !== true) throw new ScoreError(`${DEMONSTRATION_CAMPAIGN_FORMAT} is read only for a demonstration campaign: a counted campaign is in ${CAMPAIGN_FORMAT}`);
  } else if (file.format !== CAMPAIGN_FORMAT) {
    throw new ScoreError(`A campaign file is in format ${String(file.format)}, where ${CAMPAIGN_FORMAT} is expected`);
  }
  checkDemonstration(file);
  const byPath = new Map(versioned.map((entry) => [entry.path, entry.input]));
  const find = (path: string) => {
    const found = byPath.get(path);
    if (found === undefined) throw new ScoreError(`The campaign cites ${path}, which is not a versioned measure`);
    return found;
  };
  if (file.format === CAMPAIGN_FORMAT) checkFreezeFields(file, find);
  checkSecondFreezeFields(file, versioned, measureFiles);
  const references = file.references.map(find);
  // En campaign/2, les relances des runs se listent aussi (G1) : elles ne
  // sont pas des références.
  const isRun = (path: string) => file.format === CAMPAIGN_FORMAT && find(path).measure.candidate.path !== REFERENCE_CANDIDATE;
  const runRemeasured = file.remeasured.filter(({ measure }) => isRun(measure));
  for (const { measure: path } of runRemeasured) {
    const { measure } = find(path);
    if (!measure.counted) throw new ScoreError(`Measure ${measure.measureId} of the campaign is not counted`);
    if (benchCommit(measure) !== file.benchCommit) throw new ScoreError(`Measure ${measure.measureId} has bench commit ${benchCommit(measure)}, where the campaign declares ${file.benchCommit}`);
    if (measure.verdict.category !== "invalid") throw new ScoreError(`Measure ${measure.measureId} is listed as remeasured and is not invalid (${measure.verdict.category}): only an invalid measure is remeasured`);
  }
  const remeasured = file.remeasured.filter((entry) => !runRemeasured.includes(entry)).map(({ measure }) => find(measure));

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
    checkCalibrationInputs(measure);
    const differences = campaignDifferences(first.measure, measure);
    if (differences.length > 0) throw new ScoreError(`Measure ${measure.measureId} is not of the campaign of ${first.measure.measureId}: ${differences.join(", ")}`);
  }

  for (const { measure } of remeasured) {
    if (measure.verdict.category !== "invalid") throw new ScoreError(`Measure ${measure.measureId} is listed as remeasured and is not invalid (${measure.verdict.category}): only an invalid measure is remeasured`);
  }
  const cited = new Set([...file.references, ...file.remeasured.map(({ measure }) => measure)]);
  for (const { path, input } of versioned) {
    const { measure } = input;
    if (measure.counted && measure.candidate.path === REFERENCE_CANDIDATE && benchCommit(measure) === file.benchCommit && !cited.has(path)) {
      throw new ScoreError(`The campaign leaves out ${path}, a counted reference measure of its commit`);
    }
    if (file.format === CAMPAIGN_FORMAT && measure.counted && measure.verdict.category === "invalid" && benchCommit(measure) === file.benchCommit && !cited.has(path)) {
      throw new ScoreError(`The campaign leaves out ${path}, an invalid counted measure of its commit: a relaunch is listed`);
    }
  }
  if (references.length !== CAMPAIGN_REFERENCES) throw new ScoreError(`The campaign lists ${references.length} reference measures, where a campaign has ${CAMPAIGN_REFERENCES}`);
  checkReferences(references, table, traps);
  const legacyAudit = citedLegacyAudit(file, references, legacy);
  const runs = file.format === CAMPAIGN_FORMAT ? citedCalibrationRuns(file, references, calibrationRuns) : undefined;
  return { file, references, remeasured: file.remeasured, readings: campaignReadings(references), ...(legacyAudit === undefined ? {} : { legacyAudit }), ...(runs === undefined ? {} : { calibrationRuns: runs }) };
}

const COMMIT = /^[0-9a-f]{40}$/;

// Les exécutions d'étalonnage (#249) : les références, dont les entrées
// d'étalonnage sont contrôlées, disent quelles entrées sont celles du commit.
function citedCalibrationRuns(file: CampaignFile, references: readonly ScoreInput[], given: CampaignInputs["calibrationRuns"]): CheckedCalibrationRuns {
  const declared = file.calibrationRuns;
  if (declared === undefined || !Array.isArray(declared.attempts) || typeof declared.snapshot?.file !== "string") throw new ScoreError("The campaign gives no list of its calibration runs (calibrationRuns)");
  if (given === undefined) throw new ScoreError(`The campaign cites ${declared.snapshot.file}, and no calibration runs snapshot is given`);
  // Le contrôle en ligne ne lit que ces emplacements (revue de spec de #249).
  if (!CAMPAIGN_PATH.test(given.campaignPath) || declared.snapshot.file !== calibrationRunsPath(given.campaignPath)) {
    throw new ScoreError(`A campaign/2 file is directly under results/campaigns/ and its calibration runs snapshot is beside it: ${given.campaignPath} cites ${declared.snapshot.file}`);
  }
  const measure = (references[0] as ScoreInput).measure;
  const inputsDigest = (calibration(measure) as { calibrationInputsDigest?: unknown } | null)?.calibrationInputsDigest;
  if (typeof inputsDigest !== "string") throw new ScoreError(`Measure ${measure.measureId} cites no calibration inputs: its calibration runs cannot be ruled`);
  return checkCalibrationRuns({
    declared,
    snapshot: given.snapshot,
    calibration: { ...file.calibration, text: given.calibrationText },
    inputsDigest,
    fixes: (file.abandoned ?? []).map(({ fix }) => fix),
    admittedFixes: (file.admittedFixes ?? []).map(({ commit }) => commit),
    facts: given.facts,
  });
}

// Les champs du gel des critères (G1, G4) ; leur confrontation à
// l'historique Git est dans score/freeze.ts.
function checkFreezeFields(file: CampaignFile, find: (path: string) => ScoreInput): void {
  if (typeof file.criteriaFreeze !== "string" || !COMMIT.test(file.criteriaFreeze)) throw new ScoreError("The campaign gives no commit of the criteria freeze (criteriaFreeze)");
  if (!Array.isArray(file.admittedFixes) || !Array.isArray(file.abandoned)) throw new ScoreError("The campaign gives no list of admitted fixes or of abandoned measures");
  for (const fix of file.admittedFixes) {
    if (typeof fix.commit !== "string" || !COMMIT.test(fix.commit) || !Number.isInteger(fix.pr) || fix.pr <= 0 || typeof fix.reason !== "string" || fix.reason === "") {
      throw new ScoreError(`The campaign lists an admitted fix without commit, pull request or reason: ${JSON.stringify(fix)}`);
    }
  }
  for (const group of file.abandoned) {
    if (![group.benchCommit, group.fix].every((commit) => typeof commit === "string" && COMMIT.test(commit)) || typeof group.reason !== "string" || group.reason === "" || !Array.isArray(group.measures) || group.measures.length === 0) {
      throw new ScoreError(`The campaign lists abandoned measures without bench commit, fix, reason or measures: ${JSON.stringify(group)}`);
    }
    if (group.benchCommit === file.benchCommit) throw new ScoreError(`Abandoned measures have bench commit ${group.benchCommit}, which is the commit of the campaign: measures of a restarted phase D never mix`);
    for (const path of group.measures) {
      const { measure } = find(path);
      if (!measure.counted) throw new ScoreError(`Abandoned measure ${measure.measureId} is not counted`);
      if (benchCommit(measure) !== group.benchCommit) throw new ScoreError(`Abandoned measure ${measure.measureId} has bench commit ${benchCommit(measure)}, where its group declares ${group.benchCommit}`);
    }
  }
}

// Une campagne qui a un second gel liste exactement les configurations qu'on
// lui donne ; une autre n'en liste aucune (point 1 de la revue de #310).
export function checkCampaignConfigurations(file: Pick<CampaignFile, "secondFreeze" | "configurations">, given: readonly string[]): void {
  if (file.secondFreeze === undefined) {
    if (file.configurations !== undefined) throw new ScoreError("A campaign without a second freeze lists no configuration: each names it");
    return;
  }
  const listed = Array.isArray(file.configurations) ? file.configurations.toSorted() : [];
  const sorted = [...given].toSorted();
  if (JSON.stringify(listed) !== JSON.stringify(sorted)) throw new ScoreError(`The campaign lists the configurations ${listed.length === 0 ? "none" : listed.join(", ")}, where ${sorted.join(", ")} are given`);
}

const SECOND_FREEZE_FIELDS = ["betweenFreezes", "configurations", "kitCampaign", "previousCampaign", "measures", "refusedConditions"] as const;
const CONDITIONS_FOLDER = "results/conditions/";

// Les champs du second gel (revue de conception de #310, points 1, 5, 6, 8 et
// 11) : leur forme, et la liste de toutes les mesures comptées du commit du
// banc, à leurs empreintes. Leur confrontation à Git est dans score/freeze.ts.
export function checkSecondFreezeFields(file: CampaignFile, versioned: readonly VersionedMeasure[], measureFiles: CampaignInputs["measureFiles"]): void {
  if (file.secondFreeze === undefined) {
    const carried = SECOND_FREEZE_FIELDS.filter((field) => file[field] !== undefined);
    if (carried.length > 0) throw new ScoreError(`A campaign without a second freeze carries ${carried.join(", ")}: they are of a campaign with one`);
    return;
  }
  if (typeof file.secondFreeze !== "string" || !COMMIT.test(file.secondFreeze)) throw new ScoreError("The campaign gives no commit of the second freeze (secondFreeze)");
  if (!Array.isArray(file.betweenFreezes)) throw new ScoreError("The campaign gives no list of its changes between the freezes (betweenFreezes)");
  for (const change of file.betweenFreezes) {
    const files = change.files as unknown;
    if (typeof change.commit !== "string" || !COMMIT.test(change.commit) || !Number.isInteger(change.pr) || change.pr <= 0 || !Array.isArray(files) || files.length === 0 || !files.every((path) => typeof path === "string" && path !== "") || typeof change.reason !== "string" || change.reason === "") {
      throw new ScoreError(`The campaign lists a change between the freezes without commit, pull request, files or reason: ${JSON.stringify(change)}`);
    }
  }
  const previous = file.previousCampaign;
  // La campagne AS-IS, dont elle reprend les configurations sans cadrage.
  if (previous === undefined || typeof previous.file !== "string" || typeof previous.digest !== "string" || !/^sha256:[0-9a-f]{64}$/.test(previous.digest)) throw new ScoreError("The campaign gives a previous campaign without its file and sha256");
  if (!Array.isArray(file.refusedConditions)) throw new ScoreError("The campaign gives no list of its refused readings of conditions (refusedConditions)");
  for (const path of file.refusedConditions) {
    if (typeof path !== "string" || !path.startsWith(CONDITIONS_FOLDER) || path.split("/").length !== 4 || path.split("/").some((part) => part === "" || part === "." || part === "..")) throw new ScoreError(`The campaign lists a refused reading out of ${CONDITIONS_FOLDER}: ${String(path)}`);
  }
  if (measureFiles === undefined) throw new ScoreError("The digests of the measures of a campaign with a second freeze are not given");
  if (!Array.isArray(file.measures)) throw new ScoreError("The campaign gives no list of its measures (measures)");
  const counted = new Set(versioned.filter(({ input: { measure } }) => measure.counted && benchCommit(measure) === file.benchCommit).map(({ path }) => path));
  const listed = new Set<string>();
  const sorted = (record: Readonly<Record<string, string>>) => JSON.stringify(Object.entries(record).toSorted(([a], [b]) => a.localeCompare(b)));
  for (const { path, files } of file.measures) {
    if (listed.has(path)) throw new ScoreError(`The campaign lists ${path} twice in its measures`);
    listed.add(path);
    if (!counted.has(path)) throw new ScoreError(`The campaign lists ${path} in its measures, which is not a counted measure of its bench commit`);
    const actual = measureFiles(path);
    if (actual === undefined || typeof files !== "object" || files === null || sorted(files) !== sorted(actual)) throw new ScoreError(`The campaign lists ${path} with other files or digests than it has`);
  }
  for (const path of counted) if (!listed.has(path)) throw new ScoreError(`The campaign leaves out ${path}, a counted measure of its bench commit, from its measures`);
}

// Une campagne qui en suit une autre garde son G1 et reprend ses corrections
// admises telles qu'elles sont, en tête des siennes (spec 07, « Entre G1
// (e86130b) et G2 » ; revue de la spec de #310) : un G1 plus tardif
// raccourcirait la fenêtre que betweenFreezes contrôle.
export function checkPreviousCampaign(file: CampaignFile, previous: CampaignFile): void {
  const path = file.previousCampaign?.file ?? "the previous campaign";
  if (file.criteriaFreeze !== previous.criteriaFreeze) throw new ScoreError(`The campaign has criteria freeze ${file.criteriaFreeze}, where ${path}, which it follows, has ${previous.criteriaFreeze}`);
  const theirs = previous.admittedFixes ?? [];
  const head = (file.admittedFixes ?? []).slice(0, theirs.length);
  if (JSON.stringify(head) !== JSON.stringify(theirs)) throw new ScoreError(`The admitted fixes of the campaign do not start with those of ${path}, as they are`);
}

function checkDemonstration(file: CampaignFile): void {
  const demonstration: unknown = file.demonstration;
  if (demonstration !== undefined && demonstration !== true) throw new ScoreError(`The campaign has demonstration ${String(demonstration)}, where only true is read`);
  const allowed: unknown = file.differingAuditDatabaseDates;
  if (allowed === undefined) return;
  if (allowed !== "allowed") throw new ScoreError(`The campaign has differingAuditDatabaseDates ${String(allowed)}, where only "allowed" is read`);
  if (demonstration !== true) throw new ScoreError(`The campaign has differingAuditDatabaseDates "allowed", which only a demonstration campaign (demonstration: true) may carry`);
}

function citedLegacyAudit(file: CampaignFile, references: readonly ScoreInput[], legacy: CampaignInputs["legacy"]): LegacyAudit | undefined {
  if (file.legacyAudit === undefined) return undefined;
  const { file: path, digest } = file.legacyAudit;
  const found = legacy?.audits.find((entry) => entry.path === path);
  if (legacy === undefined || found === undefined) throw new ScoreError(`The campaign cites ${path}, which is not a versioned legacy audit`);
  const actual = cited(sha256(found.text));
  if (actual !== digest) throw new ScoreError(`The campaign cites ${path} with digest ${digest}, where the file has ${actual}`);
  const audit = checkLegacyAudit(found);
  if (audit.legacyPom.sha256 !== legacy.legacyPomSha256) {
    throw new ScoreError(`Legacy audit ${path} measured another legacy: its pom.xml is ${audit.legacyPom.sha256}, the one of commit ${file.benchCommit} is ${legacy.legacyPomSha256}`);
  }
  if (file.differingAuditDatabaseDates === undefined) {
    for (const { measure } of references) {
      const mention = databaseDatesMention(measure, audit);
      if (mention !== undefined) throw new ScoreError(`The campaign compares ${mention}: freeze both databases the same day`);
    }
  }
  return audit;
}
