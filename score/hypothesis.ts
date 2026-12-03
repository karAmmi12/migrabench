// Hypothèse du protocole (spec de l'étape 5, « Profil d'outil et
// hypothèse », ADR 0011 ; revue de conception de #202, validée par Karim le
// 03/12, points C1 à C5 et D1 à D5).
//
// - La déclaration, score/hypothesis.json, nomme les trois indicateurs
//   principaux et une seule paire par côté, avant les runs : cadrage = (X
//   sans cadrage, X avec cadrage), outil = (X avec cadrage, Y avec cadrage).
//   Les autres paires sont calculées et affichées, sans décider (C3).
// - Un écart sur un indicateur est compté si les intervalles [min, max],
//   fermés, ne se chevauchent pas : deux intervalles qui se touchent se
//   chevauchent (C1). Le sens ne compte pas ; il est affiché (C2).
// - Soutenue si l'écart dû au cadrage compte sur plus d'indicateurs que
//   l'écart dû à l'outil, contredite dans le cas inverse, non tranchée sinon
//   (C5). Aucune signification statistique n'est annoncée.
// - Refus de trancher (ScoreError, jamais « non tranchée ») : déclaration
//   dont le commit ne précède pas chaque mesure comparée et chaque candidat
//   comparé (D2, D3), campagne de démonstration (D4), configurations de
//   campagnes différentes (C4), candidat corrigé par un humain (A3).
// - Refus aussi (#233, revue de conception validée par Karim le 04/12) :
//   une paire qui nomme une configuration sans run dans N, ou sans profil
//   (F1, NoRunRefusal) ; des configurations aux N différents (F2, ADR 0011 :
//   des intervalles sur des N différents ne se jugent pas à égalité).
//
// Fonctions pures, sauf readHypothesis qui lit la déclaration : les faits Git
// et la liste des runs de candidates/ sont lus par score/declaration-git.ts
// et donnés en entrée.
import { readFileSync } from "node:fs";
import type { Interval } from "./campaign.ts";
import { CANDIDATES } from "./configuration.ts";
import { ScoreError } from "./input.ts";
import { INDICATOR_DOMAINS, INDICATORS, type IndicatorDomain, type IndicatorId, runCountOf, type ToolProfile } from "./tool-profile.ts";

export const HYPOTHESIS_FORMAT = "hypothesis/1";

// Refus de trancher sur une campagne de démonstration (D4) : une erreur à
// part, que le rapport affiche « refusé : campagne de démonstration » (#203).
export class DemonstrationRefusal extends ScoreError {
  override name = "DemonstrationRefusal";
}
export const HYPOTHESIS_FILE = "score/hypothesis.json";

// Refus de trancher sur une paire qui nomme une configuration sans run (F1) :
// le rapport l'affiche « refusé : configuration sans run ». Sans ce refus,
// une configuration sans run donnerait des indicateurs non évaluables, donc
// « non tranchée ».
export class NoRunRefusal extends ScoreError {
  override name = "NoRunRefusal";
}

export interface HypothesisFile {
  format: typeof HYPOTHESIS_FORMAT;
  indicators: IndicatorId[];
  // Domaine de chaque indicateur : tous les runs, ou les runs complets.
  domains: Record<IndicatorId, IndicatorDomain>;
  // Identifiants de configuration (results/configurations/).
  pairs: { framing: [string, string]; tool: [string, string] };
  overlap: "closed";
  // Aucune signification statistique n'est annoncée (ADR 0011).
  statisticalSignificance: "not-claimed";
}

// Faits Git de la déclaration (score/declaration-git.ts).
export interface DeclarationFacts {
  file: string;
  // Dernier commit qui a modifié la déclaration, et son contenu à ce commit.
  commit: string;
  declared: HypothesisFile;
  // Dossiers de runs de candidates/ (candidates/<répertoire>/<run>).
  candidates: readonly string[];
  // Le commit donné descend-il du commit de la déclaration (ou l'est-il) ?
  descends: (commit: string) => boolean;
  // Commit qui ajoute le candidat (sa sortie brute, ADR 0010), et les
  // corrections humaines : commits qui le modifient ensuite hors de
  // provenance/, et le commit qui l'ajoute s'il l'a déplacé d'ailleurs.
  candidateHistory: (candidate: string) => { addedIn: string; corrections: string[] };
}

export type IndicatorGap = { status: "gap"; higher: "first" | "second" } | { status: "overlap" } | { status: "not-evaluable" };

export interface PairResult {
  side: "framing" | "tool";
  configurations: [string, string];
  decisive: boolean;
  indicators: Record<IndicatorId, IndicatorGap>;
  // Indicateurs dont l'écart est compté, dans l'ordre de la déclaration.
  counted: IndicatorId[];
}

export type HypothesisOutcome = "supported" | "contradicted" | "undecided";

export interface HypothesisVerdict {
  format: "hypothesis-verdict/1";
  declaration: { file: string; commit: string };
  outcome: HypothesisOutcome;
  framing: PairResult;
  tool: PairResult;
  otherPairs: PairResult[];
}

export function readHypothesis(path: URL = new URL("./hypothesis.json", import.meta.url)): HypothesisFile {
  return JSON.parse(readFileSync(path, "utf8")) as HypothesisFile;
}

// Écart sur un indicateur entre deux configurations (C1, C2, B4).
export function indicatorGap(first: Interval | undefined, second: Interval | undefined): IndicatorGap {
  if (first === undefined || second === undefined) return { status: "not-evaluable" };
  if (first.max < second.min) return { status: "gap", higher: "second" };
  if (second.max < first.min) return { status: "gap", higher: "first" };
  return { status: "overlap" };
}

export function hypothesisVerdict(declaration: HypothesisFile, profiles: readonly ToolProfile[], facts: DeclarationFacts): HypothesisVerdict {
  checkDeclaration(declaration);
  // La démonstration d'abord : son rapport n'a que des configurations hors
  // de la déclaration (#203).
  for (const profile of profiles) {
    if (profile.campaign.demonstration) throw new DemonstrationRefusal(`Campaign ${profile.campaign.file} of configuration ${profile.configuration.id} is a demonstration campaign: it never decides the hypothesis`);
  }
  if (JSON.stringify(declaration) !== JSON.stringify(facts.declared)) throw new ScoreError(`The declaration given is not ${facts.file} at its commit ${facts.commit}`);
  const byId = new Map(profiles.map((profile) => [profile.configuration.id, profile]));
  const find = (id: string): ToolProfile => {
    const found = byId.get(id);
    if (found === undefined) throw new NoRunRefusal(`The declaration names configuration ${id}, which has no profile`);
    if (runCountOf(found) === 0) throw new NoRunRefusal(`Configuration ${id} has no run in N: a pair that names it does not decide`);
    return found;
  };
  const [without, framed] = declaration.pairs.framing.map(find) as [ToolProfile, ToolProfile];
  const [toolFirst, toolSecond] = declaration.pairs.tool.map(find) as [ToolProfile, ToolProfile];
  if (without.configuration.tool !== framed.configuration.tool || without.configuration.framing === framed.configuration.framing) {
    throw new ScoreError("The framing pair must compare one tool with two framings");
  }
  if (toolFirst !== framed) throw new ScoreError(`The tool pair must start from ${framed.configuration.id}, the framed configuration of the framing pair`);
  if (toolFirst.configuration.framing !== toolSecond.configuration.framing || toolFirst.configuration.tool === toolSecond.configuration.tool) {
    throw new ScoreError("The tool pair must compare two tools with one framing");
  }

  checkComparable(profiles, facts);

  const framing = pairResult("framing", without, framed, true);
  const tool = pairResult("tool", toolFirst, toolSecond, true);
  const decisive = new Set([pairKey(without, framed), pairKey(toolFirst, toolSecond)]);
  const otherPairs: PairResult[] = [];
  for (const side of ["framing", "tool"] as const) {
    profiles.forEach((first, index) => {
      for (const second of profiles.slice(index + 1)) {
        const sameTool = first.configuration.tool === second.configuration.tool;
        const sameFraming = first.configuration.framing === second.configuration.framing;
        const onSide = side === "framing" ? sameTool && !sameFraming : sameFraming && !sameTool;
        if (onSide && !decisive.has(pairKey(first, second))) otherPairs.push(pairResult(side, first, second, false));
      }
    });
  }
  const outcome: HypothesisOutcome = framing.counted.length > tool.counted.length ? "supported" : framing.counted.length < tool.counted.length ? "contradicted" : "undecided";
  return { format: "hypothesis-verdict/1", declaration: { file: facts.file, commit: facts.commit }, outcome, framing, tool, otherPairs };
}

function checkDeclaration(declaration: HypothesisFile): void {
  if (declaration.format !== HYPOTHESIS_FORMAT) throw new ScoreError(`The declaration is in format ${String(declaration.format)}, where ${HYPOTHESIS_FORMAT} is expected`);
  if (JSON.stringify(declaration.indicators) !== JSON.stringify(INDICATORS)) throw new ScoreError(`The declaration must name the indicators ${INDICATORS.join(", ")}, in this order (ADR 0011)`);
  if (JSON.stringify(declaration.domains) !== JSON.stringify(INDICATOR_DOMAINS)) throw new ScoreError(`The declaration must give the domains of ADR 0011: ${JSON.stringify(INDICATOR_DOMAINS)}`);
  if (declaration.overlap !== "closed") throw new ScoreError(`The declaration must use closed intervals, where it says ${String(declaration.overlap)}`);
  if (declaration.statisticalSignificance !== "not-claimed") throw new ScoreError("The declaration must claim no statistical significance (ADR 0011)");
}

// Toutes les configurations données, décisives ou non, sont de la même
// campagne, comptées, hors démonstration, non corrigées, et postérieures à la
// déclaration ; chaque run de candidates/ est dans une configuration et une
// seule (revue de spec de #202 : un run rangé hors de toute configuration
// sortirait de N).
function checkComparable(profiles: readonly ToolProfile[], facts: DeclarationFacts): void {
  const first = profiles[0];
  if (first === undefined) throw new ScoreError("The hypothesis needs configurations");
  const campaignOf = ({ campaign }: ToolProfile) => JSON.stringify({ file: campaign.file, benchCommit: campaign.benchCommit, references: campaign.references });
  for (const profile of profiles) {
    const { id } = profile.configuration;
    if (campaignOf(profile) !== campaignOf(first)) throw new ScoreError(`Configuration ${id} is not of the campaign of ${first.configuration.id}`);
    if (runCountOf(profile) !== runCountOf(first)) throw new ScoreError(`Configuration ${id} has N = ${runCountOf(profile)}, where ${first.configuration.id} has N = ${runCountOf(first)}: intervals over different N are not judged alike (ADR 0011)`);
    for (const run of profile.runs) {
      if (!run.counted) throw new ScoreError(`Measure ${run.measureId} of configuration ${id} is not counted: only counted measures decide the hypothesis`);
      if (!run.candidate.startsWith(CANDIDATES) || run.candidate.split("/").includes("..")) throw new ScoreError(`Candidate ${run.candidate} of configuration ${id} is not under ${CANDIDATES}: only the runs of candidates/ decide the hypothesis`);
    }
  }
  const owners = new Map<string, string[]>();
  // Un run substitué (#233, C5) est un dossier de candidates/ de sa
  // configuration, hors de N ; un relevé d'interruption n'en est pas un.
  const owned = (profile: ToolProfile) => [...profile.runs.map(({ candidate }) => candidate), ...(profile.header?.substituted ?? []).map(({ run }) => run).filter((run) => run.startsWith(CANDIDATES))];
  for (const profile of profiles) for (const candidate of owned(profile)) owners.set(candidate, [...(owners.get(candidate) ?? []), profile.configuration.id]);
  const shared = [...owners].filter(([, ids]) => ids.length > 1);
  if (shared.length > 0) throw new ScoreError(`Runs belong to several configurations: ${shared.map(([candidate, ids]) => `${candidate} (${ids.join(", ")})`).join(", ")}`);
  const orphans = facts.candidates.filter((candidate) => !owners.has(candidate));
  if (orphans.length > 0) throw new ScoreError(`Runs of ${CANDIDATES} are in no configuration given: ${orphans.join(", ")}`);
  const commit = first.campaign.benchCommit;
  if (!facts.descends(commit)) throw new ScoreError(`The declaration commit ${facts.commit} is not an ancestor of bench commit ${commit}, of the compared measures`);
  for (const profile of profiles) {
    for (const { candidate } of profile.runs) {
      const { addedIn, corrections } = facts.candidateHistory(candidate);
      if (corrections.length > 0) throw new ScoreError(`Candidate ${candidate} has human corrections (${corrections.join(", ")}): a corrected candidate is never in the profile of a tool`);
      if (!facts.descends(addedIn)) throw new ScoreError(`The declaration commit ${facts.commit} is not an ancestor of ${addedIn}, which adds candidate ${candidate}`);
    }
  }
}

function pairKey(a: ToolProfile, b: ToolProfile): string {
  return [a.configuration.id, b.configuration.id].toSorted().join("\n");
}

function pairResult(side: PairResult["side"], first: ToolProfile, second: ToolProfile, decisive: boolean): PairResult {
  const interval = (profile: ToolProfile, id: IndicatorId): Interval | undefined => {
    const { min, max } = profile.indicators[id];
    return min === undefined || max === undefined ? undefined : { min, max };
  };
  const indicators = Object.fromEntries(INDICATORS.map((id) => [id, indicatorGap(interval(first, id), interval(second, id))])) as Record<IndicatorId, IndicatorGap>;
  return { side, configurations: [first.configuration.id, second.configuration.id], decisive, indicators, counted: INDICATORS.filter((id) => indicators[id].status === "gap") };
}
