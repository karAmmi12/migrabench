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
  comparison: "better" | "equal" | "worse" | "mixed" | "reference-not-evaluable" | "reference-unstable";
  outcome: GateResult["outcome"];
  referenceOutcome: GateResult["outcome"];
  // Issues des références, quand elles divergent (#200, point C3).
  referenceOutcomes?: GateResult["outcome"][];
  // Valeurs du candidat (violations, violatingNodes, incomplete, par écran) :
  // affichées, sans effet sur l'état.
  values: Record<string, number>;
  // Valeurs « à interpréter » (point 10) : les nœuds `incomplete`, ni
  // violation ni réussite. Une violation qu'axe ne sait plus trancher (contraste
  // sur une image de fond) y passe, et son couple paraît corrigé.
  toInterpret: string[];
  // `unstable` : couples présents dans certaines références seulement,
  // écartés de la comparaison (#200, point C4).
  couples: { fixed: Couple[]; introduced: Couple[]; kept: Couple[]; unstable: Couple[] };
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

// Comparaison HAR du candidat à celle du legacy. Chaque référence de la
// campagne donne 0 aux compteurs qui jugent (#200, point C2) ; les compteurs
// « à interpréter » qui varient entre elles sont rangés en bruités par la
// campagne (score/campaign.ts), sans effet ici.
export function harComparison(candidate: GateResult, legacies: readonly GateResult[], run: MeasureRef, references: readonly MeasureRef[]): { lines: HarLine[]; defects: ReadingDefect[] } {
  legacies.forEach((legacy, index) => checkHarReference(legacy, references[index] as MeasureRef));
  const legacy = legacies[0] as GateResult;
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

// Une gravité d'axe du candidat comparée à celle du legacy. Avec plusieurs
// références (#200, point C4), seuls les couples présents dans toutes se
// comparent ; un couple présent dans certaines seulement est écarté de la
// comparaison et listé (`unstable`), que le candidat l'ait ou non.
// `severityUnstable` : couples dont la gravité varie d'une référence à
// l'autre (axeSeverityUnstable), instables à toutes leurs gravités (C4).
export function axeComparison(candidate: JudgedResult, legacies: readonly JudgedResult[], run: MeasureRef, references: readonly MeasureRef[], severityUnstable: readonly Couple[] = []): { line: AxeLine; defects: ReadingDefect[] } {
  const legacy = legacies[0] as JudgedResult;
  const { gate, name, outcome } = candidate;
  const toInterpret = Object.keys(candidate.values).filter((key) => key === "incomplete" || key.endsWith(".incomplete"));
  const base = { gate, name, outcome, referenceOutcome: legacy.outcome, values: candidate.values, toInterpret };
  const none = { fixed: [], introduced: [], kept: [], unstable: [] };

  // Règle de #197, point 3 (point 7) : le legacy n'a pas conclu. Conclu dans
  // certaines références seulement : pas de référence stable (#200, C3).
  const concludedCount = legacies.filter(concluded).length;
  if (concludedCount === 0) return { line: { ...base, comparison: "reference-not-evaluable", couples: none }, defects: [] };
  if (concludedCount < legacies.length) return { line: { ...base, comparison: "reference-unstable", referenceOutcomes: legacies.map((entry) => entry.outcome), couples: none }, defects: [] };
  legacies.forEach((entry, index) => {
    if (entry.findingsKept !== entry.findingsTotal) throw new ScoreError(`Reference ${(references[index] as MeasureRef).measureId} has truncated findings in ${gate} ${name}`);
  });
  // Point 6 : sans les couples d'un écran, aucun couple n'est crédité.
  if (!concluded(candidate)) return { line: { ...base, comparison: "worse", couples: none }, defects: [resultDefect(candidate, legacy)] };

  const has = (list: readonly Couple[], couple: Couple) => list.some((other) => sameCouple(other, couple));
  const referenceCouples = legacies.map((entry, index) => couplesOf(entry, references[index] as MeasureRef));
  const seen: Couple[] = [];
  for (const couples of referenceCouples) for (const couple of couples) if (!has(seen, couple)) seen.push(couple);
  const candidateCouples = couplesOf(candidate, run);
  const legacyCouples = seen.filter((couple) => referenceCouples.every((couples) => has(couples, couple)) && !has(severityUnstable, couple));
  const unstable = [...seen, ...candidateCouples.filter((couple) => !has(seen, couple) && has(severityUnstable, couple))].filter((couple) => !has(legacyCouples, couple));
  const truncated = candidate.findingsKept !== candidate.findingsTotal;
  // Point 9 : un couple du legacy peut être dans la partie coupée.
  const fixed = truncated ? [] : legacyCouples.filter((couple) => !has(candidateCouples, couple));
  const kept = legacyCouples.filter((couple) => has(candidateCouples, couple));
  const introduced = candidateCouples.filter((couple) => !has(seen, couple) && !has(severityUnstable, couple));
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
  return { line: { ...base, comparison, couples: { fixed, introduced, kept, unstable }, ...truncation(candidate) }, defects };
}

// Couples dont la gravité varie d'une référence à l'autre (#200, point C4) :
// présents à une gravité dans certaines références et à une autre ailleurs.
// `severities` : par gravité d'axe, son résultat dans chaque référence.
export function axeSeverityUnstable(severities: readonly (readonly JudgedResult[])[], references: readonly MeasureRef[]): Couple[] {
  const signatures = references.map((reference, index) => {
    const byCouple = new Map<string, string[]>();
    severities.forEach((results, severity) => {
      const result = results[index] as JudgedResult;
      if (!concluded(result)) return;
      for (const couple of couplesOf(result, reference)) {
        const key = JSON.stringify([couple.rule, couple.screen]);
        byCouple.set(key, [...(byCouple.get(key) ?? []), String(severity)]);
      }
    });
    return byCouple;
  });
  const keys = new Set(signatures.flatMap((byCouple) => [...byCouple.keys()]));
  const unstable: Couple[] = [];
  for (const key of keys) {
    const seen = signatures.map((byCouple) => byCouple.get(key)?.join(","));
    // Présent dans toutes les références à des gravités différentes. Absent
    // de certaines : déjà instable à sa gravité, par axeComparison.
    if (seen.every((entry) => entry !== undefined) && new Set(seen).size > 1) {
      const [rule, screen] = JSON.parse(key) as [string, string];
      unstable.push({ rule, screen });
    }
  }
  return unstable;
}

// Un résultat jugé sur lequel la porte a conclu : réussi ou échoué.
export function concluded(result: JudgedResult): boolean {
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
