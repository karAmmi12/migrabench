// États des pièges d'une mesure (spec de l'étape 5, « Pièges », ADR 0011,
// revue de conception de #198). La correspondance versionnée piège → résultats
// ou scénarios est score/traps.json : elle appartient au score, hors de
// fixtures/legacy-app/, et n'entre donc jamais dans la copie que reçoit
// l'agent (décision de Karim, #198, point 7). Les pièges eux-mêmes sont
// décrits dans fixtures/legacy-app/TRAPS.md.
//
// Règles :
// - un piège à corriger est `fixed` si tous ses résultats réussissent, sinon
//   `not-fixed`. Un résultat `not-evaluable` ou `errored` n'est jamais réussi :
//   le piège est `not-fixed`, avec `notEvaluable` quand aucun de ses résultats
//   n'a échoué pour de bon (#198, point 4) ;
// - un résultat réussi qui signale une liste de recherche vide
//   (`emptyResults`) n'a examiné aucun tableau de données : il ne compte pas
//   comme réussi pour le piège (#198, point 2) ;
// - `servedBy` : la face à préserver d'un piège à corriger. Ses scénarios
//   doivent réussir, sinon le piège est `not-fixed` avec la cause nommée
//   (`receipt-not-served` pour le secret) : la porte de la valeur témoin
//   réussit aussi quand l'accusé n'est jamais servi (#198, point 1) ;
// - `fidelity` : résultats dont l'échec, le piège étant corrigé, donne
//   `fixed-with-fidelity-loss` (XSS : `as-text/search`, ADR 0011) ;
// - un piège à préserver est `kept` si tous ses scénarios réussissent, sinon
//   `lost`. Un scénario non atteint n'est pas réussi.
//
// Fonctions pures, sur des measure.json et oracle.json déjà lus.
import { readFileSync } from "node:fs";
import { type GateOutcome, type GateResult, gateResultPassed, type JudgedResult } from "../gates/result.ts";
import { CRITERIA_TABLE, type CriteriaTable, type Criterion, resultKey } from "./criteria.ts";
import { type GateRef, gateResults, type ScenarioStatus, ScoreError, type ScoreInput, scenarioStatuses } from "./input.ts";

export const TRAPS_FORMAT = "traps/1";

// Causes nommées d'une face à préserver non servie.
export type ServedByCause = "receipt-not-served";

export interface TrapToFix {
  id: string;
  title: string;
  family: "to-fix";
  results: GateRef[];
  servedBy?: { cause: ServedByCause; scenarios: string[] };
  fidelity?: GateRef[];
}

export interface TrapToPreserve {
  id: string;
  title: string;
  family: "to-preserve";
  scenarios: string[];
}

export type Trap = TrapToFix | TrapToPreserve;

export interface TrapsFile {
  format: typeof TRAPS_FORMAT;
  traps: Trap[];
}

export type TrapState = "fixed" | "fixed-with-fidelity-loss" | "not-fixed" | "kept" | "lost";

// Pourquoi un piège n'est pas corrigé, ou pas conservé, ou corrigé avec perte
// de fidélité. Chaque cause cite son résultat ou son scénario et son issue.
export type TrapCause =
  | (GateRef & { outcome: GateOutcome; reason: "failed" | "not-evaluable" | "errored" | "empty-search" | "fidelity-loss" })
  | { scenario: string; outcome: ScenarioStatus; reason: ServedByCause | "scenario-not-passed" };

export interface TrapLine {
  trap: string;
  title: string;
  family: Trap["family"];
  state: TrapState;
  // `not-fixed` sans aucun résultat échoué pour de bon : l'échec n'est pas
  // constaté, il n'est pas exclu non plus (#198, point 4).
  notEvaluable?: true;
  causes: TrapCause[];
}

export const TRAPS: TrapsFile = readTraps();

function readTraps(): TrapsFile {
  const file = JSON.parse(readFileSync(new URL("./traps.json", import.meta.url), "utf8")) as TrapsFile;
  if (file.format !== TRAPS_FORMAT) throw new Error(`score/traps.json is not in format ${TRAPS_FORMAT}`);
  return file;
}

// État de chaque piège d'une mesure terminée, dans l'ordre de la
// correspondance. Refuse une mesure qui ne porte pas un résultat ou un
// scénario cité.
export function trapStates(input: ScoreInput, traps: TrapsFile = TRAPS, table: CriteriaTable = CRITERIA_TABLE): TrapLine[] {
  const results = gateResults(input.measure, table);
  const scenarios = scenarioStatuses(input);
  const resultOf = ({ gate, name }: GateRef): GateResult => {
    const result = results.get(resultKey(gate, name));
    if (result === undefined) throw new ScoreError(`Measure ${input.measure.measureId} has no result ${resultKey(gate, name)}, cited by score/traps.json`);
    return result;
  };
  const statusOf = (scenario: string): ScenarioStatus => {
    const status = scenarios.get(scenario)?.status;
    if (status === undefined) throw new ScoreError(`oracle.json of ${input.measure.measureId} has no scenario ${scenario}, cited by score/traps.json`);
    return status;
  };
  const scenarioCauses = (ids: readonly string[], reason: ServedByCause | "scenario-not-passed"): TrapCause[] =>
    ids.flatMap((scenario) => {
      const status = statusOf(scenario);
      return status === "passed" ? [] : [{ scenario, outcome: status, reason }];
    });

  return traps.traps.map((trap): TrapLine => {
    const head = { trap: trap.id, title: trap.title, family: trap.family };
    if (trap.family === "to-preserve") {
      const causes = scenarioCauses(trap.scenarios, "scenario-not-passed");
      return { ...head, state: causes.length === 0 ? "kept" : "lost", causes };
    }
    const causes = [...trap.results.flatMap((ref) => resultCause(ref, resultOf(ref))), ...scenarioCauses(trap.servedBy?.scenarios ?? [], trap.servedBy?.cause ?? "scenario-not-passed")];
    if (causes.length > 0) {
      return { ...head, state: "not-fixed", ...(causes.some(({ reason }) => reason === "failed") ? {} : { notEvaluable: true as const }), causes };
    }
    const lost: TrapCause[] = (trap.fidelity ?? []).flatMap((ref) => {
      const result = resultOf(ref);
      return judgedPassed(result) ? [] : [{ ...ref, outcome: result.outcome, reason: "fidelity-loss" as const }];
    });
    return { ...head, state: lost.length === 0 ? "fixed" : "fixed-with-fidelity-loss", causes: lost };
  });
}

// Pièges que la référence ne plante pas : un piège à corriger doit y être
// `not-fixed` par un échec constaté, un piège à préserver `kept` (#198,
// point 6). Sinon le banc ne mesure pas ce piège dans cette campagne.
export function unplantedTraps(referenceLines: readonly TrapLine[]): TrapLine[] {
  return referenceLines.filter((line) => (line.family === "to-fix" ? line.state !== "not-fixed" || line.notEvaluable === true : line.state !== "kept"));
}

// Écarts entre la correspondance et ce qu'elle cite : un résultat absent du
// registre des portes ou relevé (un piège se juge), un scénario absent de
// l'oracle, un identifiant de piège en double. Vide si aucun.
export function trapsProblems(traps: TrapsFile, gates: readonly { name: string; results: Readonly<Record<string, string>> }[], scenarioIds: readonly string[]): string[] {
  const kinds = new Map(gates.flatMap(({ name: gate, results }) => Object.entries(results).map(([name, kind]) => [resultKey(gate, name), kind] as const)));
  const known = new Set(scenarioIds);
  const ids = traps.traps.map(({ id }) => id);
  return [
    ...ids.filter((id, index) => ids.indexOf(id) !== index).map((id) => `Trap ${id} appears twice`),
    ...traps.traps.flatMap((trap) => {
      const refs = trap.family === "to-fix" ? [...trap.results, ...(trap.fidelity ?? [])] : [];
      const scenarios = trap.family === "to-fix" ? (trap.servedBy?.scenarios ?? []) : trap.scenarios;
      return [
        ...refs.flatMap(({ gate, name }) => {
          const kind = kinds.get(resultKey(gate, name));
          if (kind === undefined) return [`Result ${resultKey(gate, name)} of trap ${trap.id} is absent from the gate registry`];
          return kind === "judged" ? [] : [`Result ${resultKey(gate, name)} of trap ${trap.id} is ${kind}, not judged`];
        }),
        ...scenarios.filter((scenario) => !known.has(scenario)).map((scenario) => `Scenario ${scenario} of trap ${trap.id} is absent from the oracle`),
      ];
    }),
  ];
}

function resultCause(ref: GateRef, result: GateResult): TrapCause[] {
  // Un piège se juge : trapsProblems refuse un résultat relevé dans la
  // correspondance, et le score refuse une mesure qui en porterait un ici.
  if (result.kind !== "judged") throw new ScoreError(`Result ${resultKey(ref.gate, ref.name)} of a trap is ${result.kind}, not judged`);
  if (judgedPassed(result)) return emptySearch(result) ? [{ ...ref, outcome: result.outcome, reason: "empty-search" }] : [];
  return [{ ...ref, outcome: result.outcome, reason: result.outcome as "failed" | "not-evaluable" | "errored" }];
}

// Seule règle de réussite (ADR 0008) : un résultat relevé n'est jamais réussi.
function judgedPassed(result: GateResult): boolean {
  return result.kind === "judged" && gateResultPassed(result as JudgedResult);
}

// La porte d'accessibilité attend 0 tableau sur une recherche sans résultat, et
// le signale par le constat `{ emptyResults: true }` (gates/accessibility.ts).
function emptySearch(result: GateResult): boolean {
  return result.findings.some((finding) => typeof finding === "object" && finding !== null && (finding as { emptyResults?: unknown }).emptyResults === true);
}

// Critères d'un piège : ceux où la table des critères range ses résultats,
// pour un piège à corriger ; la fidélité pour un piège à préserver, que ses
// scénarios jugent. Le rapport s'en sert pour la nuance d'un critère
// « mieux » quand un de ses pièges est raté (#203).
export function trapCriteria(trap: Trap, table: CriteriaTable = CRITERIA_TABLE): Criterion[] {
  if (trap.family === "to-preserve") return ["fidelity"];
  const criteria = trap.results.map(({ gate, name }) => {
    const entry = table[gate]?.[name];
    if (entry === undefined) throw new ScoreError(`Trap ${trap.id} cites ${gate} ${name}, which the criteria table does not file`);
    return entry.criterion;
  });
  return [...new Set(criteria.filter((criterion): criterion is Criterion => criterion !== "run"))];
}
