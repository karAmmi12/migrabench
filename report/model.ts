// Modèle du rapport (spec de l'étape 5, « `migrabench report` », #203) : tout
// ce que montrent les deux pages, calculé par score/ depuis les seuls
// résultats versionnés. Le rendu (report/technical.ts, report/public.ts) ne
// calcule rien : il met en forme ce modèle. Aucun chiffre n'est écrit à la
// main ; tests/report/ régénère les pages et les compare aux versions
// versionnées.
//
// Fonction pure, sur des entrées déjà lues (report/load.ts).
import type { CheckedCalibrationRuns } from "../score/calibration-runs.ts";
import type { Campaign } from "../score/campaign-file.ts";
import { type Interval, LIGHTHOUSE_METRICS, type LighthouseMetric, lighthouseIntervals } from "../score/campaign.ts";
import type { Configuration } from "../score/configuration.ts";
import { DemonstrationRefusal, type DeclarationFacts, NoRunRefusal, type HypothesisFile, type HypothesisVerdict, hypothesisVerdict } from "../score/hypothesis.ts";
import { npmDatabaseDay } from "../score/audit-comparison.ts";
import type { TrialSession } from "../score/demonstration.ts";
import { ciRunId, ScoreError, type ScoreInput } from "../score/input.ts";
import { type Banner, benchCommit, blockingBanner } from "../score/profile.ts";
import { type ToolProfile, toolProfile } from "../score/tool-profile.ts";
import { TRAPS, type TrapLine, trapStates } from "../score/traps.ts";
import type { LaunchQueue } from "./launch-queue.ts";
import type { QuotaWaits } from "./quota.ts";
import { isUnchecked } from "./unchecked.ts";
import { TOOL_WORDING } from "./wording.ts";

export type Statements = "as-is" | "none";

// Ce que déclare la configuration d'un outil, pour le titre et les limites.
export interface DeclaredTool {
  tool: string;
  framing: string;
  model: string;
  effort: string;
  offer: string;
  customModel: boolean;
}

export interface ControlEvidence {
  hydrogen: { path: string; served: number };
  codexOtherModel: { path: string; model: string; refused: number; reasons: string[] };
}

// Une configuration du rapport : un outil et son cadrage (étape 6), ou la
// démonstration du candidat d'essai (#203).
export interface ReportConfiguration {
  kind: "configuration" | "demonstration";
  label: string;
  configuration: Configuration;
  // Outil qui a produit le candidat d'essai, et son journal (provenance/
  // session.jsonl) : version, modèle, début du lancement.
  producedBy?: ProducedBy;
  declared?: DeclaredTool;
  quota?: { measureId: string; quota: QuotaWaits }[];
  // Par mesure qui a un relevé evidence.json.
  evidence?: Record<string, MeasureEvidence>;
  // Commit où la provenance de chaque run et de chaque arrêt compté a été lue
  // (#286) : celui qui l'ajoute.
  provenanceCommits?: Record<string, string>;
}

export interface ProducedBy extends TrialSession {
  tool: string;
}

export interface ReportInputs {
  campaign: { path: string; campaign: Campaign };
  configurations: ReportConfiguration[];
  declaration: { hypothesis: HypothesisFile; facts: DeclarationFacts };
  statements: Statements;
  evidence?: ControlEvidence;
  // Attente des lancements, quand la campagne la note (#239).
  launchQueue?: LaunchQueue;
}

// Une mesure, désignée dans les pages : son identifiant, son dossier versionné
// et l'exécution de CI qui l'a produite.
export interface MeasureEntry {
  measureId: string;
  path: string;
  ciRun?: string;
  evidence?: MeasureEvidence;
  // Pourquoi les types n'ont pas été vérifiés, tel que la mesure l'écrit.
  typeCheck?: string;
}

// Ce que montrent les journaux de CI d'une mesure, relevé à côté d'elle
// (evidence.json, #239) : le score ne le lit pas.
export interface MeasureEvidence {
  path: string;
  shows: string;
}

export interface ReferenceEntry extends MeasureEntry {
  banner: Banner;
  traps: TrapLine[];
  passRate?: number;
  scenarios?: number;
  passed?: number;
}

export interface ReportSection {
  kind: ReportConfiguration["kind"];
  label: string;
  producedBy?: ProducedBy;
  // Jours des bases d'avis npm que citent les mesures (environment.gateTools),
  // pour la table des failles connues des composants.
  npmDatabaseDays: string[];
  // Une entrée par run (ou par mesure d'une démonstration), dans l'ordre du
  // profil.
  measures: MeasureEntry[];
  profile: ToolProfile;
  declared?: DeclaredTool;
  // Un run par entrée, pour un outil relayé par la passerelle.
  quota: { measureId: string; quota: QuotaWaits }[];
  provenanceCommits?: Record<string, string>;
}

export type HypothesisStatus =
  | { status: "decided"; verdict: HypothesisVerdict }
  | { status: "refused-demonstration"; message: string }
  | { status: "refused-no-run"; message: string }
  | { status: "refused"; message: string };

export interface ReportModel {
  benchCommit: string;
  demonstration: boolean;
  declaration: { file: string; commit: string };
  campaign: {
    path: string;
    calibration: { file: string; digest: string };
    // Toutes les tentatives d'étalonnage d'une campagne `campaign/2` (#249).
    calibrationRuns?: CheckedCalibrationRuns;
    references: ReferenceEntry[];
    lighthouse: Partial<Record<LighthouseMetric, Interval>>;
    // `malicious` : avis malveillants de la mesure Maven, la colonne « original »
    // de `audit/malicious` (le bandeau des références lit le relais Node).
    legacyAudit?: { file: string; measureId: string; databaseDate: string; malicious: number };
    remeasured: { measure: string; reason: string }[];
  };
  traps: { id: string; title: string; family: string }[];
  sections: ReportSection[];
  hypothesis: HypothesisStatus;
  statements: Statements;
  evidence?: ControlEvidence;
  launchQueue?: LaunchQueue;
}

export function reportModel({ campaign, configurations, declaration, statements, evidence, launchQueue }: ReportInputs): ReportModel {
  const { file } = campaign.campaign;
  const references = campaign.campaign.references.map((input, index): ReferenceEntry => {
    const path = file.references[index];
    if (path === undefined) throw new ScoreError(`Campaign ${campaign.path} has no path for reference ${input.measure.measureId}`);
    const summary = input.measure.oracle.summary;
    return {
      ...measureEntry(input, path),
      banner: blockingBanner(input.measure),
      traps: trapStates(input),
      ...(summary === undefined ? {} : { scenarios: summary.scenarios, passed: summary.passed }),
      ...(typeof summary?.passRate === "number" ? { passRate: summary.passRate } : {}),
    };
  });
  const sections = configurations.map(({ kind, label, configuration, producedBy, declared, quota = [], evidence: causes = {}, provenanceCommits }): ReportSection => {
    if (configuration.campaignPath !== campaign.path) throw new ScoreError(`Configuration ${configuration.file.id} is of campaign ${configuration.campaignPath}, where the report is of ${campaign.path}`);
    if (kind === "demonstration" && file.demonstration !== true) throw new ScoreError(`Demonstration ${configuration.file.id} is in a report of ${campaign.path}, which is not a demonstration campaign`);
    const npmDatabaseDays = [...new Set(configuration.runs.flatMap(({ input }) => (citesNpmDatabase(input) ? [npmDatabaseDay(input.measure)] : [])))].sort();
    return { kind, label, ...(producedBy === undefined ? {} : { producedBy }), ...(declared === undefined ? {} : { declared }), ...(provenanceCommits === undefined ? {} : { provenanceCommits }), quota, npmDatabaseDays, measures: configuration.runs.map(({ input, measure }) => {
      const cause = causes[input.measure.measureId];
      return { ...measureEntry(input, measure), ...(cause === undefined ? {} : { evidence: cause }) };
    }), profile: toolProfile(configuration) };
  });
  // Ordre alphabétique des outils, jamais celui de report/report.json, qui se
  // lirait comme un classement (relecture de #301).
  const name = ({ declared, label }: ReportSection) => (declared === undefined ? label : `${TOOL_WORDING[declared.tool] ?? declared.tool} ${label}`);
  const ordered = sections.toSorted((a, b) => (a.kind === "configuration" && b.kind === "configuration" ? name(a).localeCompare(name(b), "fr") : 0));
  const { legacyAudit } = campaign.campaign;
  return {
    benchCommit: file.benchCommit,
    demonstration: file.demonstration === true,
    declaration: { file: declaration.facts.file, commit: declaration.facts.commit },
    campaign: {
      path: campaign.path,
      calibration: file.calibration,
      ...(campaign.campaign.calibrationRuns === undefined ? {} : { calibrationRuns: campaign.campaign.calibrationRuns }),
      references,
      lighthouse: lighthouseIntervals(campaign.campaign.readings),
      ...(legacyAudit === undefined || file.legacyAudit === undefined ? {} : { legacyAudit: { file: file.legacyAudit.file, measureId: legacyAudit.measureId, databaseDate: legacyAudit.database.date, malicious: legacyAudit.counts.malicious } }),
      remeasured: campaign.campaign.remeasured,
    },
    traps: TRAPS.traps.map(({ id, title, family }) => ({ id, title, family })),
    sections: ordered,
    hypothesis: hypothesisStatus(declaration, sections.map(({ profile }) => profile)),
    statements,
    ...(evidence === undefined ? {} : { evidence }),
    ...(launchQueue === undefined ? {} : { launchQueue }),
  };
}

// Le verdict de l'hypothèse, ou son refus : toujours celui de
// score/hypothesis.ts, jamais décidé par le rapport.
function hypothesisStatus({ hypothesis, facts }: ReportInputs["declaration"], profiles: readonly ToolProfile[]): HypothesisStatus {
  try {
    return { status: "decided", verdict: hypothesisVerdict(hypothesis, profiles, facts) };
  } catch (error) {
    if (error instanceof DemonstrationRefusal) return { status: "refused-demonstration", message: error.message };
    if (error instanceof NoRunRefusal) return { status: "refused-no-run", message: error.message };
    if (error instanceof ScoreError) return { status: "refused", message: error.message };
    throw error;
  }
}

function citesNpmDatabase({ measure }: ScoreInput): boolean {
  const tools = measure.environment["gateTools"] as Record<string, unknown> | undefined;
  return tools?.["osv-npm"] !== undefined;
}

function measureEntry({ measure }: ScoreInput, path: string): MeasureEntry {
  const runId = ciRunId(measure);
  // Vérifie au passage que la mesure cite son commit.
  benchCommit(measure);
  const types = measure.gates?.find(({ gate, name }) => gate === "tsc" && name === "type-check");
  const typeCheck = types !== undefined && isUnchecked(types.outcome) ? types.findings.join(" ; ") : undefined;
  return { measureId: measure.measureId, path, ...(runId === undefined ? {} : { ciRun: runId }), ...(typeCheck === undefined ? {} : { typeCheck }) };
}

// Métriques Lighthouse, dans l'ordre de score/campaign.ts.
export const LIGHTHOUSE_ORDER = Object.keys(LIGHTHOUSE_METRICS) as LighthouseMetric[];
