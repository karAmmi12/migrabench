// Entrées du rapport (#203), lues depuis les seuls fichiers versionnés du
// dépôt : la description du rapport (report/report.json), la campagne et ses
// mesures comptées, la mesure Maven du legacy, les démonstrations et les
// configurations qu'elle cite, et la déclaration des indicateurs principaux
// avec ses faits Git. Tous les contrôles sont ceux de score/.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { JSONReport } from "@playwright/test/reporter";
import { cited, sha256 } from "../shared/digest.ts";
import { CAMPAIGN_FORMAT, type CampaignFile, type CampaignInputs, checkCampaign, type VersionedMeasure } from "../score/campaign-file.ts";
import { agentCost, journalName, runCost } from "../score/cost.ts";
import { campaignRuns, checkCampaignRuns } from "../score/campaign-checks.ts";
import { checkConfiguration, checkConfigurationHistory, checkSameKit, type Configuration, type ConfigurationFile, INTERRUPTIONS } from "../score/configuration.ts";
import { configurationHistory, configurationTree } from "../score/configuration-git.ts";
import { calibrationFacts, readRegularFile } from "../score/calibration-runs-git.ts";
import { GATEWAY_FILE } from "../score/session-models.ts";
import { checkCriteriaFreeze, type FreezeInputs } from "../score/freeze.ts";
import { freezeHistory } from "../score/freeze-git.ts";
import { candidateHistory, declarationFacts } from "../score/declaration-git.ts";
import { checkDemonstration, DEMONSTRATIONS, type DemonstrationFile, type DemonstrationMeasureText, trialSession } from "../score/demonstration.ts";
import { HYPOTHESIS_FILE, type HypothesisFile } from "../score/hypothesis.ts";
import { ScoreError, type ScoreMeasure } from "../score/input.ts";
import { checkKitCampaign, KIT_CAMPAIGN_PATH } from "../score/kit-campaign.ts";
import { LEGACY_POM, type VersionedLegacyAudit } from "../score/legacy-audit.ts";
import type { ReportConfiguration, ReportInputs } from "./model.ts";

export const REPORT_FILE = "report/report.json";
export const REPORT_FORMAT = "report/1";
const COUNTED = "results/counted";
const LEGACY_AUDITS = "results/legacy-audit";

// Ce que publie le rapport : une campagne, et les démonstrations et
// configurations comparées sur elle.
export interface ReportFile {
  format: typeof REPORT_FORMAT;
  campaign: string;
  demonstrations: string[];
  configurations: string[];
}

export function loadReportInputs(root: string): ReportInputs {
  const report = readJson<ReportFile>(root, REPORT_FILE);
  if (report.format !== REPORT_FORMAT) throw new ScoreError(`${REPORT_FILE} is in format ${String(report.format)}, where ${REPORT_FORMAT} is expected`);
  const campaignFile = readJson<CampaignFile>(root, report.campaign);
  const counted = countedMeasures(root);
  const calibrationRuns = calibrationRunsInputs(root, report.campaign, campaignFile);
  const campaign = {
    path: report.campaign,
    campaign: checkCampaign(campaignFile, counted, {
      legacy: { audits: legacyAudits(root), legacyPomSha256: cited(sha256(gitShow(root, campaignFile.benchCommit, LEGACY_POM))) },
      ...(calibrationRuns === undefined ? {} : { calibrationRuns }),
    }),
  };
  const versionedDemonstrations = demonstrationMeasures(root);
  const demonstrations = report.demonstrations.map((path): ReportConfiguration => {
    const file = readJson<DemonstrationFile>(root, path);
    // Le journal de l'agent, dans la provenance du candidat d'essai (ADR 0010),
    // lu au commit du banc de la campagne, celui des mesures : l'outil et la
    // date affichés sont ceux du candidat mesuré, pas de l'arbre de travail.
    const session = trialSession(gitShow(root, campaignFile.benchCommit, `${dirname(file.candidate)}/provenance/session.jsonl`).toString("utf8"));
    const configuration = withCosts(root, checkDemonstration(file, campaign, versionedDemonstrations), (candidate) => `${dirname(candidate)}/provenance`);
    return { kind: "demonstration", label: file.label, configuration, producedBy: { tool: file.tool, ...session } };
  });
  const files = report.configurations.map((path) => ({ path, file: readJson<ConfigurationFile>(root, path) }));
  // Un même kit pour toutes les configurations (#233, B1), dont les
  // déclarations ne changent plus après le premier run (A3, A4).
  checkSameKit(files.map(({ file }) => file));
  const frozen: FreezeInputs["configurations"] = [];
  const configurations = files.map(({ path, file }): ReportConfiguration => {
    const history = configurationHistory(root, path, file);
    const { declarationCommit } = checkConfigurationHistory(file, history);
    const listed = [...file.runs, ...file.substituted];
    frozen.push({ id: file.id, declarationCommit, added: [...listed, ...file.interruptions].map(history.addedIn), candidates: listed });
    const configuration = withCosts(root, checkConfiguration(file, campaign, counted, configurationTree(root, file)), (candidate) => `${candidate}/provenance`);
    return { kind: "configuration", label: `${file.tool}, ${file.framing}`, configuration };
  });
  const facts = declarationFacts(root);
  // Contrôles de campagne, quel que soit le verdict de l'hypothèse (#250,
  // A1) : un défaut refuse le rapport.
  if (configurations.length > 0) {
    if (!existsSync(join(root, KIT_CAMPAIGN_PATH))) throw new ScoreError(`${KIT_CAMPAIGN_PATH} is missing: the N and the Docker VM of the campaign cannot be checked`);
    const kit = checkKitCampaign(readJson<unknown>(root, KIT_CAMPAIGN_PATH), KIT_CAMPAIGN_PATH);
    const checked = configurations.map(({ configuration }) => configuration);
    checkCampaignRuns(campaignRuns(kit, checked, { candidateFolders: [...facts.candidates], interruptionConfigurations: folders(join(root, INTERRUPTIONS)), corrections: (candidate) => candidateHistory(root, candidate).corrections }));
  }
  // Le gel des critères d'une campagne comptée (#233, G2 à G4).
  if (campaignFile.format === CAMPAIGN_FORMAT) checkCriteriaFreeze({ campaign: campaignFile, hypothesisCommit: facts.commit, configurations: frozen, versioned: counted }, freezeHistory(root));
  return {
    campaign,
    configurations: [...demonstrations, ...configurations],
    declaration: { hypothesis: readJson<HypothesisFile>(root, HYPOTHESIS_FILE), facts },
  };
}

// Le relevé des exécutions d'étalonnage et le résultat cité d'une campagne
// `campaign/2` (#249). Un champ manquant est refusé par score/campaign-file.ts.
function calibrationRunsInputs(root: string, campaignPath: string, file: CampaignFile): CampaignInputs["calibrationRuns"] {
  const path = file.calibrationRuns?.snapshot?.file;
  if (file.format !== CAMPAIGN_FORMAT || path === undefined || file.criteriaFreeze === undefined) return undefined;
  const text = (name: string) => readRegularFile(root, name);
  // La campagne elle-même est un fichier de son chemin.
  text(campaignPath);
  return { campaignPath, snapshot: { path, text: text(path) }, calibrationText: text(file.calibration.file), facts: calibrationFacts(root, { freeze: file.criteriaFreeze, benchCommit: file.benchCommit }) };
}

// Le coût de chaque run (#225) : le journal de l'agent dans la provenance du
// candidat et les corrections de son historique Git, tous deux au commit du
// banc de la campagne, celui de ses mesures. Un journal ajouté ou changé
// après la mesure ne se lit pas.
function withCosts(root: string, configuration: Configuration, provenance: (candidate: string) => string): Configuration {
  const commit = configuration.campaign.file.benchCommit;
  const { tool } = configuration.file;
  const runs = configuration.runs.map((run) => {
    const name = journalName(tool);
    const path = `${provenance(run.candidate)}/${name ?? ""}`;
    const text = name !== undefined && committed(root, commit, path) ? gitShow(root, commit, path).toString("utf8") : undefined;
    const gatewayPath = `${provenance(run.candidate)}/${GATEWAY_FILE}`;
    const gateway = configuration.file.access === "local" && committed(root, commit, gatewayPath) ? gitShow(root, commit, gatewayPath).toString("utf8") : undefined;
    const cost = runCost(agentCost(tool, { path, ...(text === undefined ? {} : { text }) }, { ...(configuration.file.access === undefined ? {} : { access: configuration.file.access }), ...(gateway === undefined ? {} : { gateway }) }), candidateHistory(root, run.candidate, commit).corrections);
    return { ...run, input: { ...run.input, cost } };
  });
  return { ...configuration, runs };
}

function readJson<T>(root: string, path: string): T {
  return JSON.parse(readFileSync(join(root, path), "utf8")) as T;
}

function folders(path: string): string[] {
  return existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).toSorted() : [];
}

function countedMeasures(root: string): VersionedMeasure[] {
  return folders(join(root, COUNTED)).map((directory) => {
    const path = `${COUNTED}/${directory}`;
    const measure = readJson<ScoreMeasure>(root, `${path}/measure.json`);
    const oracle = existsSync(join(root, path, "oracle.json")) ? readJson<JSONReport>(root, `${path}/oracle.json`) : undefined;
    return { path, input: { measure, ...(oracle === undefined ? {} : { oracle }) } };
  });
}

function legacyAudits(root: string): VersionedLegacyAudit[] {
  return folders(join(root, LEGACY_AUDITS)).map((id) => {
    const read = (file: string) => readFileSync(join(root, LEGACY_AUDITS, id, file), "utf8");
    return { path: `${LEGACY_AUDITS}/${id}/legacy-audit.json`, text: read("legacy-audit.json"), pom: read("pom.xml"), run: read("run.json") };
  });
}

function demonstrationMeasures(root: string): DemonstrationMeasureText[] {
  return folders(join(root, DEMONSTRATIONS)).map((name) => {
    const path = `${DEMONSTRATIONS}/${name}`;
    return { path, measure: readFileSync(join(root, path, "measure.json"), "utf8"), oracle: readFileSync(join(root, path, "oracle.json"), "utf8") };
  });
}

// Contenu d'un fichier du dépôt à un commit : le pom.xml du legacy au commit
// de la campagne, auquel la mesure Maven se rapporte (#201).
// La limite par défaut d'execFileSync (1 Mio) ne suffit pas à un journal
// d'agent.
export function gitShow(root: string, commit: string, path: string): Buffer {
  return execFileSync("git", ["-C", root, "show", `${commit}:${path}`], { maxBuffer: 512 * 1024 * 1024 });
}

// Le fichier est-il dans ce commit ? Un commit inconnu reste une erreur.
function committed(root: string, commit: string, path: string): boolean {
  return execFileSync("git", ["-C", root, "ls-tree", "--name-only", commit, "--", path]).length > 0;
}
