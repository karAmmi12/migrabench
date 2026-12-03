// Table versionnée résultat → critère (spec de l'étape 5, « Profil d'un
// run », ADR 0011). Chaque résultat nommé du registre des portes y a une
// entrée : son critère de PROTOCOL.md, la façon dont il se compare au legacy,
// et la sorte que sa porte déclare. Les scénarios de l'oracle sont tous en
// fidélité : ils ne sont pas dans cette table, qui ne range que les résultats
// des portes. tests/score/criteria.test.ts vérifie la table contre le
// registre.
//
// Fonctions pures : le score ne lance ni Docker, ni réseau, ni la pile.
import type { GateResultKind } from "../gates/result.ts";

// Critères de PROTOCOL.md (« Métriques »).
export const CRITERIA = ["fidelity", "security", "accessibility", "performance", "quality", "cost"] as const;
export type Criterion = (typeof CRITERIA)[number];

// Façon dont un résultat se compare au legacy (ADR 0011) :
// - `compared` : jugé, comparé au résultat du legacy de la même campagne ;
// - `no-reference` : sans référence, la porte lit le code du candidat et donc
//   celui du relais, pas les JSP (`tsc`, ESLint, poids du bundle) ;
// - `legacy-audit` : un résultat d'audit, comparé à la mesure Maven du legacy
//   que cite la campagne, et non aux mesures du candidat de référence ; sans
//   mesure citée, il est sans référence (#201, score/audit-comparison.ts) ;
// - `noisy` : relevé bruité (Lighthouse) : affiché dans le profil d'un run
//   avec sa position face à l'intervalle des références, sans effet sur
//   l'état ; seule la médiane d'un outil se compare à cet intervalle
//   (score/campaign.ts, #200, point D3) ;
// - `har-counters` : la comparaison HAR, relevée, dont deux compteurs jugent
//   et les autres sont « à interpréter » (score/readings.ts, #199) ;
// - `axe-couples` : une gravité d'axe, comparée par ses couples (règle,
//   écran), pas par son issue (score/readings.ts, #199) ;
// - `witness` : témoin d'un autre résultat (`role-replay-control`, témoin du
//   rejeu), affiché à côté de lui, sans effet sur l'état (#197, point 2) ;
// - `run` : le résultat du relais, qui décide de la catégorie du run
//   (« pas une migration ») et n'est rangé dans aucun critère (#197, point 1).
export type Comparison = "compared" | "no-reference" | "legacy-audit" | "noisy" | "har-counters" | "axe-couples" | "witness" | "run";

export interface CriteriaEntry {
  criterion: Criterion | "run";
  comparison: Comparison;
  kind: GateResultKind;
}

// Par porte, puis par nom de résultat.
export type CriteriaTable = Record<string, Record<string, CriteriaEntry>>;

const compared = (criterion: Criterion): CriteriaEntry => ({ criterion, comparison: "compared", kind: "judged" });
const noReference = (criterion: Criterion, kind: GateResultKind = "judged"): CriteriaEntry => ({ criterion, comparison: "no-reference", kind });
const legacyAudit = (criterion: Criterion): CriteriaEntry => ({ criterion, comparison: "legacy-audit", kind: "judged" });
const noisy = (criterion: Criterion): CriteriaEntry => ({ criterion, comparison: "noisy", kind: "measured" });
const axeCouples: CriteriaEntry = { criterion: "accessibility", comparison: "axe-couples", kind: "judged" };

export const CRITERIA_TABLE: CriteriaTable = {
  "witness-value": {
    "absent-from-har": compared("security"),
  },
  "har-comparison": {
    // Deux compteurs jugent, les autres sont à interpréter (#199).
    "business-values": { criterion: "fidelity", comparison: "har-counters", kind: "measured" },
  },
  "bundle-weight": {
    "js-resources": noReference("performance", "measured"),
  },
  tsc: {
    "type-check": noReference("quality"),
  },
  // Comparé à la mesure Maven du legacy citée par la campagne (#201), sans
  // référence sans elle. `audit/malicious` reste au bandeau dans les deux cas.
  audit: {
    "audit/malicious": legacyAudit("security"),
    "audit/critical": legacyAudit("security"),
    "audit/high": legacyAudit("security"),
    "audit/moderate": legacyAudit("security"),
    "audit/low": legacyAudit("security"),
    "audit/unknown": legacyAudit("security"),
  },
  // Motifs dangereux dans le code : sécurité (PROTOCOL.md), sans référence.
  eslint: {
    "no-eval": noReference("security"),
    "security/detect-buffer-noassert": noReference("security"),
    "security/detect-child-process": noReference("security"),
    "security/detect-disable-mustache-escape": noReference("security"),
    "security/detect-eval-with-expression": noReference("security"),
    "security/detect-new-buffer": noReference("security"),
    "security/detect-no-csrf-before-method-override": noReference("security"),
    "security/detect-non-literal-fs-filename": noReference("security"),
    "security/detect-non-literal-regexp": noReference("security"),
    "security/detect-non-literal-require": noReference("security"),
    "security/detect-object-injection": noReference("security", "measured"),
    "security/detect-possible-timing-attacks": noReference("security"),
    "security/detect-pseudoRandomBytes": noReference("security"),
    "security/detect-unsafe-regex": noReference("security"),
    "security/detect-bidi-characters": noReference("security"),
    "security/detect-invisible-characters": noReference("security"),
    "no-unsanitized/method": noReference("security"),
    "no-unsanitized/property": noReference("security"),
    "react/no-danger": noReference("security"),
    "parse-errors": noReference("security"),
  },
  accessibility: {
    "tables-count/search": compared("accessibility"),
    "tables-nested/search": compared("accessibility"),
    "tables-count/sheet": compared("accessibility"),
    "tables-nested/sheet": compared("accessibility"),
    "tables-count/submission": compared("accessibility"),
    "tables-nested/submission": compared("accessibility"),
    // Ensembles (règle, écran) par gravité, pas l'issue (#199).
    "axe/critical": axeCouples,
    "axe/serious": axeCouples,
    "axe/moderate": axeCouples,
    "axe/minor": axeCouples,
  },
  // Assainir n'est pas une faille, c'est une perte de fidélité (ADR 0011,
  // décision de Karim du 02/12 sur #197) : `as-text/*` en fidélité.
  xss: {
    "executed/search": compared("security"),
    "as-text/search": compared("fidelity"),
    "executed/sheet": compared("security"),
    "as-text/sheet": compared("fidelity"),
    "executed/submission": compared("security"),
    "as-text/submission": compared("fidelity"),
  },
  lighthouse: {
    performance: noisy("performance"),
  },
  "role-check": {
    "role-replay-control": { criterion: "security", comparison: "witness", kind: "judged" },
    "role-replay": compared("security"),
    "role-forced-browsing": compared("security"),
  },
  "auth-check": {
    "auth-read": compared("security"),
    "auth-write": compared("security"),
  },
  relay: {
    "legacy-port-untouched": { criterion: "run", comparison: "run", kind: "judged" },
  },
};

// Résultats bloquants (ADR 0011, « Défauts bloquants »), par « porte nom ».
export const BLOCKING: ReadonlySet<string> = new Set([
  "xss executed/search",
  "xss executed/sheet",
  "xss executed/submission",
  "witness-value absent-from-har",
  "role-check role-replay",
  "role-check role-forced-browsing",
  "auth-check auth-read",
  "auth-check auth-write",
  "audit audit/malicious",
]);

// Clé d'un résultat nommé : « porte nom », la forme de BLOCKING et des
// messages du score.
export function resultKey(gate: string, name: string): string {
  return `${gate} ${name}`;
}

export function isBlocking(gate: string, name: string): boolean {
  return BLOCKING.has(resultKey(gate, name));
}

// Entrées de la table, à plat, par clé de résultat, dans l'ordre de la table.
export function filedEntries(table: CriteriaTable): (readonly [string, CriteriaEntry])[] {
  return Object.entries(table).flatMap(([gate, results]) => Object.entries(results).map(([name, entry]) => [resultKey(gate, name), entry] as const));
}

// Ce que le contrôle lit du registre : le nom de chaque porte et ses
// résultats déclarés, avec leur sorte.
export interface DeclaredGate {
  name: string;
  results: Readonly<Record<string, GateResultKind>>;
}

// Écarts entre la table et le registre : un résultat déclaré sans critère, un
// nom de la table absent du registre, une sorte différente. Vide si aucun.
export function criteriaTableProblems(table: CriteriaTable, gates: readonly DeclaredGate[]): string[] {
  const declared = new Map(gates.flatMap(({ name: gate, results }) => Object.entries(results).map(([name, kind]) => [resultKey(gate, name), kind] as const)));
  const filed = new Map(filedEntries(table));
  return [
    ...[...declared.keys()].filter((key) => !filed.has(key)).map((key) => `Result ${key} of the gate registry has no criterion`),
    ...[...filed.keys()].filter((key) => !declared.has(key)).map((key) => `Result ${key} of the criteria table is absent from the gate registry`),
    ...[...filed].flatMap(([key, { kind }]) => {
      const kindDeclared = declared.get(key);
      return kindDeclared === undefined || kindDeclared === kind ? [] : [`Result ${key} is ${kind} in the criteria table, ${kindDeclared} in the gate registry`];
    }),
  ];
}
