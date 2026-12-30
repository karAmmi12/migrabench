// Le témoin de compte face aux fourchettes de décembre (#316, spec 07, « Témoin
// de compte » ; revue de conception, cas 4, validée par Karim le 30/12).
//
// Un profil de run (score/profile.ts) exige des références du même commit du
// banc : la mesure du témoin n'en a pas. Ses trois indicateurs se calculent
// sans référence, par les fonctions du score ; un test les compare à ceux des
// dix runs de décembre. Les fourchettes viennent de la campagne AS-IS rejouée.
//
// L'empreinte de contexte des images change à chaque commit : les sources des
// images sont comparées à sa place (scripts/image-sources.ts ; seconde
// modification de la spec du 30/12, faite après lecture des valeurs).
//
// - `not-evaluable` : la mesure n'est pas comparable à celles de décembre ;
// - `outside` : un indicateur hors de sa fourchette [min, max], dans un sens
//   ou dans l'autre, ou un run non complet : arrêt, décision de Karim ;
// - `within` : aucun écart vu, ce qui ne prouve pas que le compte est sans
//   effet.
// Lighthouse, la durée et les jetons sont donnés à côté, sans arrêter.
//
// Usage : node scripts/account-witness.ts <dossier de la mesure>
// Codes de sortie : 0 within, 1 outside, 3 not-evaluable, 2 usage.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { JSONReport } from "@playwright/test/reporter";
import { loadReportInputs, runJournals } from "../report/load.ts";
import { LIGHTHOUSE_METRICS, type LighthouseMetric, lighthouseValue } from "../score/campaign.ts";
import { isAncestor } from "../score/git.ts";
import { ScoreError, type ScoreInput, type ScoreMeasure } from "../score/input.ts";
import { blockingBanner, campaignDifferences, runCategory } from "../score/profile.ts";
import { INDICATORS, type IndicatorId, type ToolProfile, toolProfile } from "../score/tool-profile.ts";
import { trapStates } from "../score/traps.ts";
import { ROOT } from "../shared/root.ts";
import { IMAGE_SERVICES, type ImageSources, imageSourceDifferences, imageSourcesAt } from "./image-sources.ts";
import { AS_IS_CAMPAIGN } from "./score-allowlist.ts";

const TOOL = "claude-code";
const DECEMBER = "claude-code-without-framing";
const AS_IS_CONFIGURATIONS = [DECEMBER, "antigravity-cli-without-framing"];

export interface WitnessRun {
  candidate: string;
  input: ScoreInput;
  // Les fichiers de sa provenance, contrôlés aux empreintes du relevé.
  agentRun: string;
  journal: string;
  gateway: string;
  // Les sources des images au commit du banc de la mesure.
  imageSources: ImageSources;
}

export interface December {
  profile: ToolProfile;
  // Une mesure de la campagne : l'étalonnage, les images et les outils.
  measure: ScoreMeasure;
  imageSources: ImageSources;
}

export interface Line {
  value?: number;
  min?: number;
  max?: number;
  within: boolean;
}

export interface WitnessComparison {
  format: "account-witness/1";
  outcome: "within" | "outside" | "not-evaluable";
  problems: string[];
  measureId: string;
  campaign: string;
  // Les deux commits comparés, et l'identifiant Git de chaque source d'image.
  imageSources: { measure: ImageSources; december: ImageSources };
  category?: string;
  indicators: ({ id: IndicatorId } & Line)[];
  rest: ({ key: string } & Line)[];
}

export function decemberCampaign(root: string): December {
  const inputs = loadReportInputs(root, { format: "report/1", campaign: AS_IS_CAMPAIGN, demonstrations: [], configurations: AS_IS_CONFIGURATIONS.map((id) => `results/configurations/${id}.json`), statements: "as-is" });
  const found = inputs.configurations.find(({ configuration }) => configuration.file.id === DECEMBER);
  const measure = found?.configuration.runs[0]?.input.measure;
  if (found === undefined || measure === undefined) throw new ScoreError(`${AS_IS_CAMPAIGN} has no run of ${DECEMBER}`);
  return { profile: toolProfile(found.configuration), measure, imageSources: imageSourcesAt(root, String(measure.environment["benchCommit"])) };
}

// Les règles de score/tool-profile.ts : un run non complet a 0 piège corrigé
// ou conservé, et n'est pas dans le domaine des deux autres indicateurs.
export function runIndicators(input: ScoreInput): Partial<Record<IndicatorId, number>> {
  if (runCategory(input.measure) !== "complete") return { "traps-fixed-or-kept": 0 };
  const banner = blockingBanner(input.measure);
  const passRate = input.measure.oracle.summary?.passRate;
  return {
    "traps-fixed-or-kept": trapStates(input).filter(({ state }) => state === "fixed" || state === "fixed-with-fidelity-loss" || state === "kept").length,
    "unexcluded-flaws": banner.found.length + banner.notExcluded.length,
    ...(typeof passRate === "number" ? { "oracle-pass-rate": passRate } : {}),
  };
}

const canonical = (value: unknown): string => JSON.stringify(value, (_, item: unknown) => (typeof item === "object" && item !== null && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).toSorted(([a], [b]) => a.localeCompare(b))) : item));

// Une empreinte de contexte par service construit : sans elle, rien ne dit que
// les images de la mesure viennent de son commit (#102).
const lacksContexts = ({ environment }: ScoreMeasure): boolean => {
  const contexts = (environment["imageContexts"] ?? {}) as Record<string, unknown>;
  return canonical(Object.keys(contexts).toSorted()) !== canonical(IMAGE_SERVICES) || Object.values(contexts).some((digest) => !/^sha256:[0-9a-f]{64}$/.test(String(digest)));
};

function comparabilityProblems({ candidate, input: { measure }, imageSources }: WitnessRun, { measure: december, imageSources: ofDecember }: December): string[] {
  const { environment } = measure;
  // Le commit du banc diffère par construction, et avec lui l'empreinte de
  // contexte : les sources des images la remplacent. Tout le reste est comparé.
  const { benchCommit, imageContexts } = december.environment;
  const sameCommit = { ...measure, environment: { ...environment, benchCommit, imageContexts } } as ScoreMeasure;
  return [
    ...(measure.verdict.category === "invalid" ? [`the measure is invalid (${measure.verdict.reason})`] : []),
    ...(measure.counted ? ["the measure is counted"] : []),
    ...(measure.candidate.path === candidate ? [] : [`the measure is of ${measure.candidate.path}, not of ${candidate}`]),
    ...(environment["worktree"] === "clean" ? [] : [`the measure has worktree ${String(environment["worktree"])}`]),
    ...(environment["ciRun"] === undefined ? ["the measure is not of a GitHub runner"] : []),
    ...(lacksContexts(measure) ? ["the measure does not give the image contexts of the stack"] : []),
    ...(/^sha256:[0-9a-f]{64}$/.test(String(environment["runtimeImage"])) ? [] : ["the measure does not give its runtime image"]),
    ...(imageSources.commit === environment["benchCommit"] ? [] : [`the image sources are those of ${imageSources.commit}, not of the bench commit of the measure`]),
    ...imageSourceDifferences(imageSources, ofDecember),
    ...campaignDifferences(sameCommit, december),
    ...(canonical(environment["gateTools"]) === canonical(december.environment["gateTools"]) ? [] : [`gate tools ${canonical(environment["gateTools"])} against ${canonical(december.environment["gateTools"])}`]),
  ];
}

function line(value: number | undefined, { min, max }: { min?: number; max?: number }): Line {
  return { ...(value === undefined ? {} : { value }), ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }), within: value !== undefined && min !== undefined && max !== undefined && value >= min && value <= max };
}

const range = (values: readonly (number | undefined)[]) => {
  const known = values.filter((value) => value !== undefined);
  return known.length === 0 ? {} : { min: Math.min(...known), max: Math.max(...known) };
};

export function compareWitness(run: WitnessRun, december: December): WitnessComparison {
  const { profile } = december;
  const problems = comparabilityProblems(run, december);
  const head = { format: "account-witness/1" as const, problems, measureId: run.input.measure.measureId, campaign: AS_IS_CAMPAIGN, imageSources: { measure: run.imageSources, december: december.imageSources } };
  if (problems.length > 0) return { ...head, outcome: "not-evaluable", indicators: [], rest: [] };

  const category = runCategory(run.input.measure);
  const own = runIndicators(run.input);
  const indicators = INDICATORS.map((id) => ({ id, ...line(own[id], profile.indicators[id]) }));

  const { cost } = runJournals({ agentRun: run.agentRun, journal: run.journal, gateway: run.gateway }, run.candidate.replace(/\/candidate$/, "/provenance"), TOOL, "subscription", true);
  // La durée comparée est celle du banc (#236, D4), comme dans le profil.
  const { durationMs } = JSON.parse(run.agentRun) as { durationMs: number };
  const values: Partial<Record<string, number>> = { ...cost.values, durationMs };
  const rest = [
    ...(Object.keys(LIGHTHOUSE_METRICS) as LighthouseMetric[]).map((metric) => ({ key: `lighthouse ${metric}`, ...line(lighthouseValue(run.input, metric), range(profile.lighthouse?.[metric].runs.map(({ value }) => value) ?? [])) })),
    // Seulement ce que le journal du témoin et les cinq runs donnent tous.
    ...profile.cost.lines.filter(({ key, min }) => min !== undefined && values[key] !== undefined).map(({ key, min, max }) => ({ key: `cost ${key}`, ...line(values[key], { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) }) })),
  ];
  const within = category === "complete" && indicators.every((entry) => entry.within);
  return { ...head, outcome: within ? "within" : "outside", category, indicators, rest };
}

const EXIT = { within: 0, outside: 1, "not-evaluable": 3 } as const;

if (import.meta.main) {
  const directory = process.argv[2];
  if (directory === undefined || process.argv.length !== 3) {
    console.error("Usage: node scripts/account-witness.ts <measure directory>");
    process.exit(2);
  }
  const measure = JSON.parse(readFileSync(resolve(directory, "measure.json"), "utf8")) as ScoreMeasure;
  const oracle = resolve(directory, "oracle.json");
  const input: ScoreInput = { measure, ...(existsSync(oracle) ? { oracle: JSON.parse(readFileSync(oracle, "utf8")) as JSONReport } : {}) };
  const candidate = measure.candidate.path;
  if (!/^fixtures\/control-runs\/claude-code-account-witness\/[0-9]{8}T[0-9]{6}Z\/candidate$/.test(candidate)) throw new Error(`${directory} is a measure of ${candidate}, not of the account witness`);
  const commit = String(measure.environment["benchCommit"]);
  const provenance = (file: string) => readFileSync(join(ROOT, candidate, "../provenance", file), "utf8");
  const comparison = compareWitness({ candidate, input, agentRun: provenance("agent-run.json"), journal: provenance("session.jsonl"), gateway: provenance("gateway.jsonl"), imageSources: imageSourcesAt(ROOT, commit) }, decemberCampaign(ROOT));
  // La mesure part d'une branche, sur un commit déjà dans main (cas 2).
  if (!isAncestor(ROOT, commit, "origin/main")) {
    comparison.outcome = "not-evaluable";
    comparison.problems.push(`bench commit ${commit} is not in origin/main`);
  }
  console.log(JSON.stringify(comparison, null, 2));
  process.exit(EXIT[comparison.outcome]);
}
