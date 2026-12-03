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
import { type CampaignFile, checkCampaign, type VersionedMeasure } from "../score/campaign-file.ts";
import { CANDIDATES, checkConfiguration, type ConfigurationFile } from "../score/configuration.ts";
import { declarationFacts } from "../score/declaration-git.ts";
import { checkDemonstration, DEMONSTRATIONS, type DemonstrationFile, type DemonstrationMeasureText, trialSession } from "../score/demonstration.ts";
import { HYPOTHESIS_FILE, type HypothesisFile } from "../score/hypothesis.ts";
import { ScoreError, type ScoreMeasure } from "../score/input.ts";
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
  const campaign = {
    path: report.campaign,
    campaign: checkCampaign(campaignFile, counted, { legacy: { audits: legacyAudits(root), legacyPomSha256: cited(sha256(gitShow(root, campaignFile.benchCommit, LEGACY_POM))) } }),
  };
  const versionedDemonstrations = demonstrationMeasures(root);
  const demonstrations = report.demonstrations.map((path): ReportConfiguration => {
    const file = readJson<DemonstrationFile>(root, path);
    // Le journal de l'agent, dans la provenance du candidat d'essai (ADR 0010),
    // lu au commit du banc de la campagne, celui des mesures : l'outil et la
    // date affichés sont ceux du candidat mesuré, pas de l'arbre de travail.
    const session = trialSession(gitShow(root, campaignFile.benchCommit, `${dirname(file.candidate)}/provenance/session.jsonl`).toString("utf8"));
    return { kind: "demonstration", label: file.label, configuration: checkDemonstration(file, campaign, versionedDemonstrations), producedBy: { tool: file.tool, ...session } };
  });
  const configurations = report.configurations.map((path): ReportConfiguration => {
    const file = readJson<ConfigurationFile>(root, path);
    return { kind: "configuration", label: `${file.tool}, ${file.framing}`, configuration: checkConfiguration(file, campaign, counted, candidateRuns(root, file.directory)) };
  });
  return {
    campaign,
    configurations: [...demonstrations, ...configurations],
    declaration: { hypothesis: readJson<HypothesisFile>(root, HYPOTHESIS_FILE), facts: declarationFacts(root) },
  };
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

// Dossiers de runs d'un répertoire de candidates/.
function candidateRuns(root: string, directory: string): string[] {
  if (!directory.startsWith(CANDIDATES)) return [];
  return folders(join(root, directory)).map((run) => `${directory}/${run}`);
}

// Contenu d'un fichier du dépôt à un commit : le pom.xml du legacy au commit
// de la campagne, auquel la mesure Maven se rapporte (#201).
function gitShow(root: string, commit: string, path: string): Buffer {
  return execFileSync("git", ["-C", root, "show", `${commit}:${path}`]);
}
