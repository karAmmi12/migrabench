// Comparaison HAR (spec de l'étape 4, « Comparaison HAR (relevée) ») : les
// valeurs métier que le navigateur envoie au candidat pendant l'oracle,
// comparées à celles qu'il envoie au legacy (gates/expected-payloads.json).
// La comparaison porte sur des ensembles de valeurs par scénario, jamais sur
// les noms de champs (ADR 0002).
//
// Un résultat relevé, `business-values` :
// - `examined` : les scénarios qui ont au moins une requête vers le candidat.
//   `not-evaluable` seulement s'il n'y en a aucun ;
// - `values`, tous scénarios confondus :
//   - `missing` : valeurs de référence que le candidat n'envoie pas ;
//   - `extra` : valeurs envoyées qui ne sont pas de référence, segments de
//     chemin exceptés (mots de route) ;
//   - `extraDataset` : valeurs envoyées, segments de chemin compris, qui ne
//     sont pas de référence et égalent une valeur du jeu de données étendu
//     (dossiers, date figée, codes et libellés de statut) ;
//   - `missingOnWrites`, `extraOnWrites`, `extraDatasetOnWrites` : les mêmes
//     comptes, des écritures du candidat contre celles du legacy ;
//   - `missingOnPassed`, `extraOnPassed` : sur les seuls scénarios réussis ;
//   - `unreadBodies` : corps envoyés que le HAR ne permet pas de lire ;
//   - `foreignOrigins` : origines du candidat autres que la principale ;
// - `findings` : corps non lus, origines étrangères, valeurs en trop du jeu de
//   données, manquantes, puis les autres en trop. `on: "writes"` dit qu'un
//   écart n'existe que sur les écritures ;
// - `raw` : chaque HAR, et `gates/har-comparison/comparison.json`, le détail
//   par scénario, non tronqué.
import { access, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import type { JSONReport, JSONReportSpec, JSONReportSuite } from "@playwright/test/reporter";
import { archiveReference } from "../oracle/archive-reference.ts";
import { VARIANT_ANNOTATION } from "../oracle/collect.ts";
import { citedFileSha256 } from "../shared/digest.ts";
import { ROOT } from "../shared/root.ts";
import { saveGateRaw } from "./raw.ts";
import type { Gate } from "./registry.ts";
import { measured } from "./result.ts";
import { normalizeValue, type Sent, type SentHar, sentValues, trafficOf, type UnreadReason } from "./sent-values.ts";

const GATE = "har-comparison";
// Délai de conception : la lecture des HAR d'une exécution de l'oracle.
const HAR_COMPARISON_TIMEOUT_MS = 60_000;
// Longueur gardée d'une valeur dans un constat.
const VALUE_LIMIT = 250;

export const EXPECTED_PAYLOADS_FILE = "gates/expected-payloads.json";
export const DATASET_FILE = "fixtures/legacy-app/src/main/resources/dossiers.json";
export const STATUS_FILE = "fixtures/legacy-app/src/main/java/fr/migrabench/legacy/model/Status.java";

// Valeurs envoyées au legacy par un scénario, brutes, vides écartées.
export interface ExpectedScenario {
  reads: string[];
  writes: string[];
}
export interface ExpectedPayloads {
  provenance: { run: string; benchCommit: string; baseUrl: string; result: string };
  // Empreinte des fichiers dont dépendent les valeurs.
  inputs: Record<string, string>;
  scenarios: Record<string, ExpectedScenario>;
}

export interface Dataset {
  // Valeurs normalisées du jeu de données étendu.
  values: ReadonlySet<string>;
  numbers: readonly string[];
}

// Un scénario du résultat de l'oracle et son HAR, joints par la pièce jointe
// `har`, jamais par le nom du dossier.
export interface OracleScenario {
  title: string;
  passed: boolean;
  // Variante `maxlength=input-blocked` : l'oracle n'a pas soumis le formulaire.
  inputBlocked: boolean;
  har: string;
}

export function oracleScenarios(report: JSONReport): OracleScenario[] {
  const specs = (suite: JSONReportSuite): JSONReportSpec[] => [...suite.specs, ...(suite.suites ?? []).flatMap(specs)];
  return report.suites.flatMap(specs).map(({ title, tests }) => {
    const [test] = tests;
    const result = test?.results.at(-1);
    const har = result?.attachments.find(({ name }) => name === "har")?.path;
    if (test === undefined || result === undefined || har === undefined) throw new Error(`oracle.json: scenario ${title} has no har attachment`);
    return {
      title,
      passed: result.status === "passed" && test.status === "expected",
      inputBlocked: [...test.annotations, ...result.annotations].some(({ type, description }) => type === VARIANT_ANNOTATION && description === "maxlength=input-blocked"),
      har,
    };
  });
}

// Jeu de données étendu : les valeurs des dossiers, la date figée, les codes
// et les libellés de statut. Les libellés sont dans l'énumération Java.
export function extendedDataset(dossiersJson: string, statusJava: string, frozenDate: string): Dataset {
  const { dossiers } = JSON.parse(dossiersJson) as { dossiers: Record<string, string>[] };
  const statuses = [...statusJava.matchAll(/^\s*([A-Z_]+)\("([^"]+)"/gm)].flatMap(([, code = "", label = ""]) => [code, label]);
  if (dossiers.length === 0 || statuses.length === 0) throw new Error("The dataset has no dossier or no status");
  const values = new Set<string>();
  for (const raw of [...dossiers.flatMap((dossier) => Object.values(dossier)), ...statuses, frozenDate]) {
    const value = normalizeValue(raw);
    if (value !== undefined) values.add(value);
  }
  return { values, numbers: dossiers.map(({ number = "" }) => number) };
}

export interface Comparison {
  missing: string[];
  extra: string[];
  extraDataset: string[];
}
export interface ScenarioComparison {
  all: Comparison;
  writes: Comparison;
}

export interface ComparisonRules {
  dataset: ReadonlySet<string>;
  // Références d'archivage de la mesure, en majuscules : ignorées.
  archiveReferences: ReadonlySet<string>;
  inputBlocked: boolean;
}

export function compareScenario(expected: ExpectedScenario, sent: Pick<Sent, "reads" | "writes" | "readSegments" | "writeSegments">, { dataset, archiveReferences, inputBlocked }: ComparisonRules): ScenarioComparison {
  const setOf = (...lists: (readonly string[])[]) =>
    new Set(lists.flat().flatMap((raw) => (archiveReferences.has(raw.toUpperCase()) ? [] : (normalizeValue(raw) ?? []))));
  const compare = (due: Set<string>, known: Set<string>, values: Set<string>, segments: Set<string>): Comparison => ({
    missing: [...due].filter((value) => !values.has(value) && !segments.has(value)),
    extra: [...values].filter((value) => !known.has(value)),
    extraDataset: [...new Set([...values, ...segments])].filter((value) => !known.has(value) && dataset.has(value)),
  });
  // Formulaire que l'oracle n'a pas soumis : ses valeurs ne sont pas attendues.
  const dueWrites = inputBlocked ? [] : expected.writes;
  return {
    all: compare(setOf(expected.reads, dueWrites), setOf(expected.reads, expected.writes), setOf(sent.reads, sent.writes), setOf(sent.readSegments, sent.writeSegments)),
    writes: compare(setOf(dueWrites), setOf(expected.writes), setOf(sent.writes), setOf(sent.writeSegments)),
  };
}

interface Cut {
  value: string;
  // Longueur réelle, la valeur étant coupée à VALUE_LIMIT.
  length: number;
}
type Finding =
  | { kind: "unread-body"; scenario: string; method: string; url: string; reason: UnreadReason }
  | { kind: "foreign-origin"; origin: string; requests: number; scenarios: number }
  | ({ kind: "extra-dataset" | "missing" | "extra"; scenario: string; on: "all" | "writes" } & Cut);

const cut = (value: string): Cut => ({ value: value.slice(0, VALUE_LIMIT), length: value.length });

export interface ComparedScenario {
  title: string;
  passed: boolean;
  inputBlocked: boolean;
  sent: Sent;
  comparison: ScenarioComparison;
}

export interface HarComparison {
  examined: number;
  findings: Finding[];
  values: Record<"missing" | "extra" | "extraDataset" | "missingOnWrites" | "extraOnWrites" | "extraDatasetOnWrites" | "missingOnPassed" | "extraOnPassed" | "unreadBodies" | "foreignOrigins", number>;
}

export function summarizeComparison(scenarios: readonly ComparedScenario[]): HarComparison {
  const total = (pick: (scenario: ComparedScenario) => number) => scenarios.reduce((sum, scenario) => sum + pick(scenario), 0);
  const onPassed = (scenario: ComparedScenario, list: readonly string[]) => (scenario.passed ? list.length : 0);
  const unread = scenarios.flatMap(({ title, sent }): Finding[] => sent.unread.map(({ method, url, reason }) => ({ kind: "unread-body", scenario: title, method, url: url.slice(0, VALUE_LIMIT), reason })));
  const origins = new Map<string, { requests: number; scenarios: number }>();
  for (const { sent } of scenarios) {
    for (const [origin, requests] of sent.foreign) {
      const known = origins.get(origin) ?? { requests: 0, scenarios: 0 };
      origins.set(origin, { requests: known.requests + requests, scenarios: known.scenarios + 1 });
    }
  }
  const foreign = [...origins].map(([origin, counts]): Finding => ({ kind: "foreign-origin", origin: origin.slice(0, VALUE_LIMIT), ...counts }));
  const gaps = (kind: "extra-dataset" | "missing" | "extra", pick: (comparison: Comparison) => readonly string[]) =>
    scenarios.flatMap(({ title, comparison: { all, writes } }): Finding[] => {
      const everywhere = new Set(pick(all));
      const onWrites = pick(writes).filter((value) => !everywhere.has(value));
      const finding = (on: "all" | "writes") => (value: string): Finding => ({ kind, scenario: title, on, ...cut(value) });
      return [...[...everywhere].map(finding("all")), ...onWrites.map(finding("writes"))];
    });
  // Une valeur du jeu de données n'est citée qu'une fois, en `extra-dataset`.
  const otherExtra = ({ extra, extraDataset }: Comparison) => {
    const known = new Set(extraDataset);
    return extra.filter((value) => !known.has(value));
  };
  return {
    examined: scenarios.filter(({ sent }) => sent.requests > 0).length,
    findings: [...unread, ...foreign, ...gaps("extra-dataset", ({ extraDataset }) => extraDataset), ...gaps("missing", ({ missing }) => missing), ...gaps("extra", otherExtra)],
    values: {
      missing: total(({ comparison }) => comparison.all.missing.length),
      extra: total(({ comparison }) => comparison.all.extra.length),
      extraDataset: total(({ comparison }) => comparison.all.extraDataset.length),
      missingOnWrites: total(({ comparison }) => comparison.writes.missing.length),
      extraOnWrites: total(({ comparison }) => comparison.writes.extra.length),
      extraDatasetOnWrites: total(({ comparison }) => comparison.writes.extraDataset.length),
      missingOnPassed: total((scenario) => onPassed(scenario, scenario.comparison.all.missing)),
      extraOnPassed: total((scenario) => onPassed(scenario, scenario.comparison.all.extra)),
      unreadBodies: unread.length,
      foreignOrigins: foreign.length,
    },
  };
}

// Lue et validée : une référence absente ou mal formée est une erreur du banc.
export function parseExpectedPayloads(json: string): ExpectedPayloads {
  const payloads = JSON.parse(json) as Partial<ExpectedPayloads>;
  const strings = (list: unknown) => Array.isArray(list) && list.every((value) => typeof value === "string");
  const scenarios = Object.entries(payloads.scenarios ?? {});
  if (scenarios.length === 0) throw new Error(`${EXPECTED_PAYLOADS_FILE} has no scenario`);
  for (const [title, scenario] of scenarios) {
    if (!strings(scenario?.reads) || !strings(scenario?.writes)) throw new Error(`${EXPECTED_PAYLOADS_FILE}: scenario ${title} is malformed`);
  }
  return payloads as ExpectedPayloads;
}

// Les scénarios de l'oracle et ceux de la référence sont les mêmes.
export function checkSameScenarios(oracle: readonly string[], reference: readonly string[]): void {
  const only = (list: readonly string[], other: readonly string[]) => list.filter((title) => !other.includes(title));
  const differences = [...only(oracle, reference), ...only(reference, oracle)];
  if (differences.length > 0) throw new Error(`The oracle and ${EXPECTED_PAYLOADS_FILE} do not have the same scenarios: ${differences.join(", ")}`);
}

interface Prepared {
  expected: ExpectedPayloads;
  dataset: Dataset;
  archiveReferences: ReadonlySet<string>;
  scenarios: OracleScenario[];
}

export const harComparisonGate: Gate<Prepared> = {
  name: GATE,
  group: "files",
  results: { "business-values": "measured" },
  timeoutMs: HAR_COMPARISON_TIMEOUT_MS,
  // Tous les fichiers du banc, et la présence de chaque HAR. Le contenu d'un
  // HAR vient du trafic du candidat : il n'est lu que dans l'examen (règle 7).
  prepare: async ({ rawDir, oracle }) => {
    const read = (file: string) => readFile(join(ROOT, file), "utf8");
    const expected = parseExpectedPayloads(await read(EXPECTED_PAYLOADS_FILE));
    const report = JSON.parse(await readFile(oracle.resultFile, "utf8")) as JSONReport;
    const { salt, frozenDate } = report.config.metadata as { salt?: unknown; frozenDate?: unknown };
    if (typeof salt !== "string" || salt === "") throw new Error("oracle.json has no salt");
    if (typeof frozenDate !== "string" || frozenDate === "") throw new Error("oracle.json has no frozen date");
    const dataset = extendedDataset(await read(DATASET_FILE), await read(STATUS_FILE), frozenDate);
    const scenarios = oracleScenarios(report);
    checkSameScenarios(scenarios.map(({ title }) => title), Object.keys(expected.scenarios));
    await Promise.all(scenarios.map(({ har }) => access(join(rawDir, "oracle", har))));
    const archiveReferences = new Set(dataset.numbers.map((number) => archiveReference(salt, number).toUpperCase()));
    return { expected, dataset, archiveReferences, scenarios };
  },
  examine: async ({ rawDir, candidateUrl }, { expected, dataset, archiveReferences, scenarios }) => {
    const raw: Record<string, string> = {};
    const compared: ComparedScenario[] = [];
    for (const { title, passed, inputBlocked, har } of scenarios) {
      const file = join(rawDir, "oracle", har);
      raw[relative(rawDir, file)] = await citedFileSha256(file);
      const sent = sentValues(JSON.parse(await readFile(file, "utf8")) as SentHar, (url) => trafficOf(url, candidateUrl));
      const reference = expected.scenarios[title] ?? { reads: [], writes: [] };
      compared.push({ title, passed, inputBlocked, sent, comparison: compareScenario(reference, sent, { dataset: dataset.values, archiveReferences, inputBlocked }) });
    }
    const { examined, findings, values } = summarizeComparison(compared);
    const details = compared.map(({ sent, ...scenario }) => ({ ...scenario, requests: sent.requests, unread: sent.unread, foreign: Object.fromEntries(sent.foreign) }));
    const [path, digest] = await saveGateRaw(rawDir, GATE, "comparison.json", `${JSON.stringify({ values, scenarios: details }, null, 2)}\n`);
    raw[path] = digest;
    return [measured({ gate: GATE, name: "business-values", examined, findings, values, raw })];
  },
};
