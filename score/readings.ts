// Relevés déterministes (spec de l'étape 5, « Relevés déterministes »,
// ADR 0011, #199) : la comparaison HAR et les ensembles (règle, écran) d'axe,
// comparés au legacy de la même campagne.
//
// - Comparaison HAR : deux compteurs jugent, `unreadBodies` (un corps non lu
//   n'est jamais neutre) et `extraDatasetOnWrites`. Le legacy y vaut 0 par
//   construction (gates/expected-payloads.json est tiré du legacy) : au-dessus
//   de 0, le candidat est pire, et c'est un défaut introduit. Les autres
//   compteurs sont affichés « à interpréter » : un jeton anti-CSRF gonfle
//   `extraOnWrites`, un préchargement par numéro `extraDataset`, sans rien
//   abîmer.
// - Axe : pour chaque gravité, l'ensemble des couples (règle, écran) des
//   constats du legacy et celui du candidat. Un couple du legacy absent du
//   candidat est corrigé (meilleur), un couple nouveau est introduit (pire,
//   et défaut introduit). Les gravités ne sont pas pondérées ; un couple qui
//   change de gravité est corrigé à l'une et introduit à l'autre (revue de
//   conception de #199, point 8). `violatingNodes` et `incomplete` sont
//   affichés seulement.
//
// Revue de conception de #199, validée par Karim le 02/12 : un résultat non
// évaluable ou en erreur du candidat est pire, sans aucun couple crédité
// (points 1 et 6) ; une référence qui ne donne pas 0 aux compteurs qui jugent,
// ou dont les constats d'axe sont tronqués, est refusée (points 2 et 9) ; des
// constats d'axe tronqués chez le candidat ne créditent aucun couple corrigé
// (point 9). Les bruts d'axe (`raw`) ne sont pas versionnés avec la mesure :
// le score ne lit que les constats.
//
// Fonctions pures, sur des résultats de measure.json déjà lus.
import { type GateResult, gateResultPassed, type JudgedResult } from "../gates/result.ts";
import { ScoreError } from "./input.ts";

// Compteurs de `har-comparison business-values` (gates/har-comparison.ts).
export const HAR_JUDGING = ["unreadBodies", "extraDatasetOnWrites"] as const;
export const HAR_TO_INTERPRET = ["missing", "extra", "extraDataset", "missingOnWrites", "extraOnWrites", "missingOnPassed", "extraOnPassed", "foreignOrigins"] as const;
export type HarCounter = (typeof HAR_JUDGING)[number] | (typeof HAR_TO_INTERPRET)[number];

// Sorte des constats qui justifient un compteur qui juge. Limite : la porte
// range sous `on: "all"` une valeur du jeu de données envoyée à la fois en
// lecture et en écriture, sans dire qu'elle l'a été en écriture ; les constats
// cités pour `extraDatasetOnWrites` sont donc tous ceux du jeu de données,
// lectures comprises (revue de spec de #199). Le compteur, lui, ne compte que
// les écritures.
const HAR_FINDING_KIND: Record<(typeof HAR_JUDGING)[number], string> = {
  unreadBodies: "unread-body",
  extraDatasetOnWrites: "extra-dataset",
};

// Constats gardés et constats relevés, quand la porte a tronqué sa liste.
export interface TruncatedFindings {
  kept: number;
  total: number;
}

// Une ligne par compteur : comparé (les deux qui jugent) ou à interpréter.
export interface HarLine {
  gate: string;
  name: string;
  counter: HarCounter;
  comparison: "equal" | "worse" | "to-interpret";
  outcome: GateResult["outcome"];
  referenceOutcome: GateResult["outcome"];
  // Valeur du candidat ; vide si sa comparaison n'a rien relevé.
  values: Record<string, number>;
}

export interface HarCounterDefect {
  gate: string;
  name: string;
  counter: (typeof HAR_JUDGING)[number];
  outcome: GateResult["outcome"];
  referenceOutcome: GateResult["outcome"];
  values: Record<string, number>;
  findings: unknown[];
  truncatedFindings?: TruncatedFindings;
}

// Défaut introduit par un résultat entier : non évaluable ou en erreur.
export interface ResultDefect {
  gate: string;
  name: string;
  outcome: GateResult["outcome"];
  referenceOutcome: GateResult["outcome"];
  findings: unknown[];
  error?: GateResult["error"];
}

export interface Couple {
  rule: string;
  screen: string;
}

export interface AxeLine {
  gate: string;
  name: string;
  comparison: "better" | "equal" | "worse" | "mixed" | "reference-not-evaluable";
  outcome: GateResult["outcome"];
  referenceOutcome: GateResult["outcome"];
  // Valeurs du candidat (violations, violatingNodes, incomplete, par écran) :
  // affichées, sans effet sur l'état.
  values: Record<string, number>;
  // Valeurs « à interpréter » (point 10) : les nœuds `incomplete`, ni
  // violation ni réussite. Une violation qu'axe ne sait plus trancher (contraste
  // sur une image de fond) y passe, et son couple paraît corrigé.
  toInterpret: string[];
  couples: { fixed: Couple[]; introduced: Couple[]; kept: Couple[] };
  truncatedFindings?: TruncatedFindings;
}

export interface AxeCoupleDefect {
  gate: string;
  name: string;
  couple: Couple;
  outcome: GateResult["outcome"];
  referenceOutcome: GateResult["outcome"];
  findings: unknown[];
}

export type ReadingDefect = HarCounterDefect | AxeCoupleDefect | ResultDefect;

// Une mesure, désignée dans les messages du score.
interface MeasureRef {
  measureId: string;
}

// Comparaison HAR du candidat à celle du legacy.
export function harComparison(candidate: GateResult, legacy: GateResult, run: MeasureRef, reference: MeasureRef): { lines: HarLine[]; defects: ReadingDefect[] } {
  checkHarReference(legacy, reference);
  const { gate, name, outcome } = candidate;
  const base = { gate, name, outcome, referenceOutcome: legacy.outcome };

  if (outcome !== "measured") {
    // Jamais de 0 supposé (point 1) : les deux compteurs qui jugent sont pires.
    const lines: HarLine[] = [
      ...HAR_JUDGING.map((counter): HarLine => ({ ...base, counter, comparison: "worse", values: {} })),
      ...HAR_TO_INTERPRET.map((counter): HarLine => ({ ...base, counter, comparison: "to-interpret", values: {} })),
    ];
    return { lines, defects: [resultDefect(candidate, legacy)] };
  }

  const value = (counter: HarCounter) => {
    const found = candidate.values[counter];
    if (typeof found !== "number") throw new ScoreError(`Measure ${run.measureId} has no counter ${counter} in its HAR comparison`);
    return found;
  };
  const lines: HarLine[] = [];
  const defects: ReadingDefect[] = [];
  for (const counter of HAR_JUDGING) {
    const count = value(counter);
    lines.push({ ...base, counter, comparison: count > 0 ? "worse" : "equal", values: { [counter]: count } });
    if (count > 0) {
      const findings = candidate.findings.filter((finding) => kindOf(finding) === HAR_FINDING_KIND[counter]);
      defects.push({ ...base, counter, values: { [counter]: count }, findings, ...truncation(candidate) });
    }
  }
  for (const counter of HAR_TO_INTERPRET) lines.push({ ...base, counter, comparison: "to-interpret", values: { [counter]: value(counter) } });
  return { lines, defects };
}

// Le legacy donne 0 aux compteurs qui jugent (point 2) : sinon « pire que le
// legacy » n'a plus de sens, et le score refuse la référence.
function checkHarReference(legacy: GateResult, reference: MeasureRef): void {
  if (legacy.outcome !== "measured") throw new ScoreError(`Reference ${reference.measureId}: its HAR comparison is ${legacy.outcome}, where the legacy is measured`);
  for (const counter of HAR_JUDGING) {
    const count = legacy.values[counter];
    if (count !== 0) throw new ScoreError(`Reference ${reference.measureId} has ${counter} ${String(count)} in its HAR comparison, where the legacy gives 0`);
  }
}

// Une gravité d'axe du candidat comparée à celle du legacy.
export function axeComparison(candidate: JudgedResult, legacy: JudgedResult, run: MeasureRef, reference: MeasureRef): { line: AxeLine; defects: ReadingDefect[] } {
  const { gate, name, outcome } = candidate;
  const toInterpret = Object.keys(candidate.values).filter((key) => key === "incomplete" || key.endsWith(".incomplete"));
  const base = { gate, name, outcome, referenceOutcome: legacy.outcome, values: candidate.values, toInterpret };
  const none = { fixed: [], introduced: [], kept: [] };

  // Règle de #197, point 3 (point 7) : le legacy n'a pas conclu.
  if (!concluded(legacy)) return { line: { ...base, comparison: "reference-not-evaluable", couples: none }, defects: [] };
  if (legacy.findingsKept !== legacy.findingsTotal) throw new ScoreError(`Reference ${reference.measureId} has truncated findings in ${gate} ${name}`);
  // Point 6 : sans les couples d'un écran, aucun couple n'est crédité.
  if (!concluded(candidate)) return { line: { ...base, comparison: "worse", couples: none }, defects: [resultDefect(candidate, legacy)] };

  const legacyCouples = couplesOf(legacy, reference);
  const candidateCouples = couplesOf(candidate, run);
  const truncated = candidate.findingsKept !== candidate.findingsTotal;
  const has = (list: readonly Couple[], couple: Couple) => list.some((other) => sameCouple(other, couple));
  // Point 9 : un couple du legacy peut être dans la partie coupée.
  const fixed = truncated ? [] : legacyCouples.filter((couple) => !has(candidateCouples, couple));
  const kept = legacyCouples.filter((couple) => has(candidateCouples, couple));
  const introduced = candidateCouples.filter((couple) => !has(legacyCouples, couple));
  const comparison = fixed.length > 0 && introduced.length > 0 ? "mixed" : fixed.length > 0 ? "better" : introduced.length > 0 ? "worse" : "equal";
  const defects = introduced.map((couple): AxeCoupleDefect => ({
    gate,
    name,
    couple,
    outcome,
    referenceOutcome: legacy.outcome,
    findings: candidate.findings.filter((finding) => {
      const parsed = coupleOf(finding);
      return parsed !== undefined && sameCouple(parsed, couple);
    }),
  }));
  return { line: { ...base, comparison, couples: { fixed, introduced, kept }, ...truncation(candidate) }, defects };
}

function concluded(result: JudgedResult): boolean {
  return result.outcome === "failed" || gateResultPassed(result);
}

// Couples des constats d'une gravité, sans doublon, dans leur ordre.
function couplesOf(result: JudgedResult, measure: MeasureRef): Couple[] {
  const couples: Couple[] = [];
  for (const finding of result.findings) {
    const couple = coupleOf(finding);
    if (couple === undefined) throw new ScoreError(`Measure ${measure.measureId} holds a finding without rule and screen in ${result.gate} ${result.name}`);
    if (!couples.some((other) => sameCouple(other, couple))) couples.push(couple);
  }
  return couples;
}

function coupleOf(finding: unknown): Couple | undefined {
  if (finding === null || typeof finding !== "object") return undefined;
  const { rule, screen } = finding as Record<string, unknown>;
  return typeof rule === "string" && typeof screen === "string" ? { rule, screen } : undefined;
}

function sameCouple(a: Couple, b: Couple): boolean {
  return a.rule === b.rule && a.screen === b.screen;
}

function kindOf(finding: unknown): unknown {
  return finding !== null && typeof finding === "object" ? (finding as Record<string, unknown>)["kind"] : undefined;
}

function truncation(result: GateResult): { truncatedFindings?: TruncatedFindings } {
  return result.findingsKept === result.findingsTotal ? {} : { truncatedFindings: { kept: result.findingsKept, total: result.findingsTotal } };
}

function resultDefect(candidate: GateResult, legacy: GateResult): ResultDefect {
  const { gate, name, outcome, findings, error } = candidate;
  return { gate, name, outcome, referenceOutcome: legacy.outcome, findings, ...(error === undefined ? {} : { error }) };
}
