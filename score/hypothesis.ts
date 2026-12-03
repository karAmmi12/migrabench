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
//
// Fonctions pures : les faits Git sont lus par score/declaration-git.ts et
// donnés en entrée.
import { readFileSync } from "node:fs";
import { ScoreError } from "./input.ts";
import { INDICATORS, type IndicatorId, type ToolProfile } from "./tool-profile.ts";

export { INDICATORS, type IndicatorId };

export const HYPOTHESIS_FORMAT = "hypothesis/1";
export const HYPOTHESIS_FILE = "score/hypothesis.json";
const CANDIDATES = "candidates/";

export interface HypothesisFile {
  format: typeof HYPOTHESIS_FORMAT;
  indicators: IndicatorId[];
  // Identifiants de configuration (results/configurations/).
  pairs: { framing: [string, string]; tool: [string, string] };
  overlap: "closed";
}

// Faits Git de la déclaration (score/declaration-git.ts).
export interface DeclarationFacts {
  file: string;
  // Dernier commit qui a modifié la déclaration.
  commit: string;
  // Le commit donné descend-il du commit de la déclaration (ou l'est-il) ?
  descends: (commit: string) => boolean;
  // Commit qui ajoute le candidat (sa sortie brute, ADR 0010), et commits
  // qui le modifient ensuite hors de provenance/ : des corrections humaines.
  candidateHistory: (candidate: string) => { addedIn: string; corrections: string[] };
}

export interface Interval {
  min: number;
  max: number;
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
  const byId = new Map(profiles.map((profile) => [profile.configuration.id, profile]));
  const find = (id: string): ToolProfile => {
    const found = byId.get(id);
    if (found === undefined) throw new ScoreError(`The declaration names configuration ${id}, which has no profile`);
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
  if (declaration.overlap !== "closed") throw new ScoreError(`The declaration must use closed intervals, where it says ${String(declaration.overlap)}`);
}

// Toutes les configurations données, décisives ou non, sont de la même
// campagne, comptées, hors démonstration, non corrigées, et postérieures à la
// déclaration.
function checkComparable(profiles: readonly ToolProfile[], facts: DeclarationFacts): void {
  const first = profiles[0];
  if (first === undefined) throw new ScoreError("The hypothesis needs configurations");
  const campaignOf = ({ campaign }: ToolProfile) => JSON.stringify({ file: campaign.file, benchCommit: campaign.benchCommit, references: campaign.references });
  for (const profile of profiles) {
    const { id } = profile.configuration;
    if (campaignOf(profile) !== campaignOf(first)) throw new ScoreError(`Configuration ${id} is not of the campaign of ${first.configuration.id}`);
    if (profile.campaign.demonstration) throw new ScoreError(`Campaign ${profile.campaign.file} of configuration ${id} is a demonstration campaign: it never decides the hypothesis`);
    for (const run of profile.runs) {
      if (!run.counted) throw new ScoreError(`Measure ${run.measureId} of configuration ${id} is not counted: a demonstration campaign never decides the hypothesis`);
      if (!run.candidate.startsWith(CANDIDATES)) throw new ScoreError(`Candidate ${run.candidate} of configuration ${id} is not under ${CANDIDATES}: a demonstration campaign never decides the hypothesis`);
    }
  }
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
