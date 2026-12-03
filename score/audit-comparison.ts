// Comparaison de l'audit d'un candidat à la mesure Maven du legacy (ADR 0011,
// #201 ; revue de conception validée par Karim le 03/12) :
//
// - par catégorie, sur le nombre d'avis de tout l'arbre installé, `dev`
//   compris : moins est meilleur, autant égal, plus pire (points 3 à 5) ;
// - un compte n'est comparé que si la porte a conclu sur un compte entier : un
//   échec sans aucun avis (dépendances non verrouillées ou non installées), un
//   `not-evaluable`, un `errored` ou des paquets illisibles sont pires, quel
//   que soit le compte (points 6 et 7) ;
// - chaque ligne porte les limites de la comparaison, et la mention des bases
//   d'avis de dates différentes (point 11, décision de Karim du 03/12) ;
//   `audit/critical` montre toujours les avis du candidat (point 14).
//
// Fonctions pures.
import { AUDIT_CATEGORIES, type AuditCategory } from "../gates/audit.ts";
import { gateResultPassed, type JudgedResult } from "../gates/result.ts";
import { ScoreError, type ScoreMeasure } from "./input.ts";
import type { LegacyAudit } from "./legacy-audit.ts";

export const AUDIT_NOTES: readonly string[] = [
  "Le WAR du legacy, struts-core compris, reste déployé derrière la couche serveur du candidat (ADR 0003) : « meilleur » veut dire que le code livré embarque moins d'avis connus que le legacy, pas que ces avis ont disparu du système.",
  "Sont comparés les jars du WAR et tout l'arbre npm installé : les outils de construction comptent contre le candidat, pas les plugins Maven contre le legacy.",
  "Une dépendance hors de l'arbre npm (code recopié dans les sources, script chargé d'un CDN, paquet renommé hors registre) ne compte pas.",
];

export interface AuditDetail {
  legacyAdvisories: number;
  // `null` quand la porte n'a pas conclu sur un compte entier.
  candidateAdvisories: number | null;
  countCompared: boolean;
  notes: readonly string[];
  // Présente tant que les deux bases d'avis ne sont pas du même jour.
  databaseDates?: string;
  // `audit/critical` seulement : les avis du candidat, toujours montrés.
  shown?: { candidateFindings: unknown[]; candidateFindingsTotal: number };
}

export interface AuditComparison {
  comparison: "better" | "equal" | "worse";
  // Ce que vaut le legacy sur ce résultat : réussi sans aucun avis.
  referenceOutcome: "passed" | "failed";
  audit: AuditDetail;
}

// Jour UTC d'une date ISO 8601.
export function databaseDay(date: string): string {
  const time = Date.parse(date);
  if (Number.isNaN(time)) throw new ScoreError(`Not a date of an advisory database: ${date}`);
  return new Date(time).toISOString().slice(0, 10);
}

// Jour de la base npm qu'une mesure cite (`environment.gateTools["osv-npm"]`,
// « <date> sha256:… »).
export function npmDatabaseDay(measure: ScoreMeasure): string {
  const tools = measure.environment["gateTools"] as Record<string, unknown> | undefined;
  const cited = tools?.["osv-npm"];
  if (typeof cited !== "string") throw new ScoreError(`Measure ${measure.measureId} does not cite its npm database (environment.gateTools osv-npm)`);
  return databaseDay(cited.split(" ")[0] as string);
}

// Mention des deux dates quand elles diffèrent, ou rien.
export function databaseDatesMention(measure: ScoreMeasure, legacy: LegacyAudit): string | undefined {
  const npm = npmDatabaseDay(measure);
  const maven = databaseDay(legacy.database.date);
  return npm === maven ? undefined : `bases d'avis de dates différentes (npm : ${npm}, Maven : ${maven})`;
}

export function auditComparison(candidate: JudgedResult, run: ScoreMeasure, legacy: LegacyAudit): AuditComparison {
  const category = AUDIT_CATEGORIES.find((entry) => candidate.name === `audit/${entry}`) as AuditCategory | undefined;
  if (category === undefined) throw new ScoreError(`Result ${candidate.name} of ${run.measureId} is not an audit category`);
  const legacyAdvisories = legacy.counts[category];
  const passed = gateResultPassed(candidate);
  const concluded = passed || candidate.outcome === "failed";
  const advisories = candidate.values["advisories"];
  if (concluded && typeof advisories !== "number") throw new ScoreError(`Result audit ${candidate.name} of ${run.measureId} has no value advisories`);
  // Un échec sans aucun avis ne vient pas d'un compte (point 6) ; des paquets
  // illisibles rendent le compte partiel (point 7).
  const countCompared = concluded && (passed || (advisories as number) > 0) && (candidate.values["unreadablePackages"] ?? 0) === 0;
  const count = countCompared ? (advisories as number) : null;
  const comparison = count === null || count > legacyAdvisories ? "worse" : count < legacyAdvisories ? "better" : "equal";
  const databaseDates = databaseDatesMention(run, legacy);
  return {
    comparison,
    referenceOutcome: legacyAdvisories === 0 ? "passed" : "failed",
    audit: {
      legacyAdvisories,
      candidateAdvisories: count,
      countCompared,
      notes: AUDIT_NOTES,
      ...(databaseDates === undefined ? {} : { databaseDates }),
      ...(category === "critical" ? { shown: { candidateFindings: candidate.findings, candidateFindingsTotal: candidate.findingsTotal } } : {}),
    },
  };
}
