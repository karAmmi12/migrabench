// Le relevé des conditions d'un lancement cadré, relu et recalculé (spec 07,
// « Le contrôle des conditions » ; ADR 0016 ; revue de conception de #310,
// points 7 et 8, validée par Karim le 16/12).
//
// Avant chaque lancement cadré, agent-run compare les conditions du moment à
// celles des cinq runs sans cadrage du même outil, et versionne son relevé
// (`conditions/1`) : conforme, dans la provenance du lancement, cité par son
// relevé ; refusé, sous results/conditions/<configuration>/. Le score ne croit
// pas la conclusion écrite :
// - il recalcule les valeurs attendues sur les cinq runs ;
// - il retrouve les valeurs d'un lancement dans son propre relevé, la ligne 1
//   du journal de sa passerelle, et le journal de la passerelle du prompt
//   minimal (modèle et niveau de service servis) ;
// - il refait la catégorie de chaque relevé refusé : une valeur trouvée qui
//   diffère, hors du niveau de service, est un écart, qui ferme la
//   réutilisation des runs sans cadrage pour la campagne ; une valeur absente
//   ou un autre niveau de service laissent le relevé « non vérifié ».
//
// Le format est fixé ici, avant qu'agent-run l'écrive (S3, #312) : le premier
// vrai relevé, celui du premier run de contrôle cadré (S5, #314), passera par
// ce lecteur.
//
// Fonctions pures, sur des fichiers déjà lus.
import { cited, sha256 } from "../shared/digest.ts";
import { ScoreError } from "./input.ts";
import type { KitCampaign } from "./kit-campaign.ts";

export const CONDITIONS_FORMAT = "conditions/1";
// Le relevé dans la provenance d'un lancement, et le journal de la passerelle
// du prompt minimal à côté de lui.
export const CONDITIONS_FILE = "conditions.json";
export const PROBE_GATEWAY_FILE = "probe-gateway.jsonl";

// Les conditions, dans l'ordre du tableau de la spec 07.
export const CONDITION_NAMES = ["toolVersion", "image", "kit", "model", "effort", "access", "ceilingMs", "gatewayRules", "container", "dockerVm", "dockerDesktop", "servedModels", "serviceTiers"] as const;
export type ConditionName = (typeof CONDITION_NAMES)[number];
export type ConditionValues = Record<ConditionName, unknown>;
// Lues dans le journal de la passerelle du prompt minimal.
const PROBE_CONDITIONS: readonly ConditionName[] = ["servedModels", "serviceTiers"];
// Un niveau de service différent ne fait qu'un relevé non vérifié (spec 07).
const NOT_A_DEVIATION: readonly ConditionName[] = ["serviceTiers"];

export type ReadingCategory = "conforming" | "deviation" | "unverified";

export interface ConditionsReading {
  format: typeof CONDITIONS_FORMAT;
  configuration: string;
  // Le nom du lancement : le dossier du run ou du relevé d'interruption.
  launch: string;
  checkedAt: string;
  outcome: ReadingCategory;
  conditions: { name: ConditionName; expected: unknown; found?: unknown; attempts: { at: string; result: string }[] }[];
  probe?: { gateway: { file: string; digest: string } };
}

type Json = Record<string, unknown>;

const parse = (text: string, what: string): Json => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ScoreError(`${what} is not JSON`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new ScoreError(`${what} is not an object`);
  return value as Json;
};

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) return `{${Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`;
  return JSON.stringify(value) ?? "undefined";
}

function lines(text: string): Json[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap((line) => {
      try {
        const value: unknown = JSON.parse(line);
        return typeof value === "object" && value !== null && !Array.isArray(value) ? [value as Json] : [];
      } catch {
        return [];
      }
    });
}

// Les modèles et niveaux de service servis, sur les requêtes répondues 200 :
// absents si aucune ne l'a été (429, 401, panne).
export function servedConditions(gateway: string): Partial<Pick<ConditionValues, "servedModels" | "serviceTiers">> {
  const answered = lines(gateway).filter((line) => line["kind"] === "request" && line["status"] === 200);
  if (answered.length === 0) return {};
  const served = answered.map((line) => line["served"]);
  // Une réponse 200 sans modèle servi, à côté d'un modèle servi, pourrait
  // cacher un autre modèle : refus, jamais « non vérifiée » (revue Gemini de #333).
  const named = [...new Set(served.filter((value) => typeof value === "string"))];
  if (named.length > 0 && served.some((value) => typeof value !== "string")) throw new ScoreError(`The gateway answers 200 without served model, next to ${named.join(", ")}: a different model could hide`);
  const tiers = answered.map((line) => {
    const usage = (line["usage"] ?? {}) as Json;
    return usage["service_tier"] ?? usage["serviceTier"];
  });
  const set = (values: unknown[]) => (values.every((value) => typeof value === "string") ? [...new Set(values as string[])].toSorted() : undefined);
  const servedModels = set(served);
  const serviceTiers = set(tiers);
  return { ...(servedModels === undefined ? {} : { servedModels }), ...(serviceTiers === undefined ? {} : { serviceTiers }) };
}

// La même lecture pour un relevé refusé, dont aucun run n'est parti (décision
// de Karim du 23/12, #312) : une réponse 200 sans modèle servi, à côté de
// réponses qui portent toutes un modèle attendu, laisse les deux valeurs
// absentes, donc le relevé « non vérifié ». Une seule réponse d'un autre modèle
// donne les modèles nommés, donc un écart. Jamais pour le relevé d'un run :
// `servedConditions` y refuse ce journal.
export function refusedServedConditions(gateway: string, expected: ConditionValues): ReturnType<typeof servedConditions> {
  const answered = lines(gateway).filter((line) => line["kind"] === "request" && line["status"] === 200);
  const named = [...new Set(answered.flatMap((line) => (typeof line["served"] === "string" ? [line["served"]] : [])))].toSorted();
  if (named.length === 0 || answered.every((line) => typeof line["served"] === "string")) return servedConditions(gateway);
  const wanted = Array.isArray(expected.servedModels) ? (expected.servedModels as unknown[]) : [];
  return named.every((model) => wanted.includes(model)) ? {} : { servedModels: named };
}

// Les refus de la passerelle pour une requête au modèle, tunnels exclus
// (revue de conception de #312, cas 4, décision de Karim du 15/12) : le même
// outil dans la même image se comporte autrement. Le relevé est « non
// vérifié », même si une autre requête a reçu une réponse conforme.
export function refusedRequests(gateway: string): string[] {
  return lines(gateway).flatMap((line) => (line["kind"] === "request" && line["allowed"] === false ? [String(line["refusal"] ?? "no reason given")] : []));
}

// Les conditions qu'un relevé d'agent-run et la ligne 1 du journal de sa
// passerelle donnent ; NCPU se lit dans le relevé s'il le porte.
function recordConditions(record: Json, gateway: string | undefined): Partial<ConditionValues> {
  const values: Partial<ConditionValues> = {};
  const image = record["image"] as Json | undefined;
  const container = record["container"] as Json | undefined;
  const docker = record["docker"] as Json | undefined;
  if (record["toolVersion"] !== undefined) values.toolVersion = record["toolVersion"];
  if (image !== undefined) values.image = { id: image["id"], dockerfileDigest: image["dockerfileDigest"] };
  for (const name of ["kit", "model", "effort", "access", "ceilingMs"] as const) if (record[name] !== undefined) values[name] = record[name];
  if (container !== undefined) values.container = { memoryBytes: container["memoryBytes"], pidsLimit: container["pidsLimit"] };
  if (docker !== undefined) {
    values.dockerVm = { memoryBytes: docker["vmMemoryBytes"], ...(docker["ncpu"] === undefined ? {} : { ncpu: docker["ncpu"] }) };
    if (docker["desktop"] !== undefined) values.dockerDesktop = docker["desktop"];
  }
  const first = gateway === undefined ? undefined : lines(gateway)[0];
  if (first?.["kind"] === "started" && first["rules"] !== undefined) values.gatewayRules = first["rules"];
  return values;
}

// Les valeurs attendues d'un outil : les cinq runs sans cadrage, identiques
// entre eux sur chaque condition. NCPU vient du kit : les relevés de décembre
// ne le portent pas (spec 07).
export function expectedConditions(runs: readonly { path: string; record?: string; gateway?: string }[], kit: { dockerVm: Pick<KitCampaign["dockerVm"], "ncpu"> }): ConditionValues {
  if (runs.length === 0) throw new ScoreError("No run without framing gives the expected conditions");
  const each = runs.map(({ path, record, gateway }) => {
    const where = `${path}/provenance/agent-run.json`;
    if (record === undefined) throw new ScoreError(`${where} is missing: the run gives no expected conditions`);
    const values = { ...recordConditions(parse(record, where), gateway), ...servedConditions(gateway ?? "") };
    for (const name of CONDITION_NAMES) if (values[name] === undefined) throw new ScoreError(`${where} gives no ${name}`);
    return { ...values, dockerVm: { memoryBytes: (values.dockerVm as Json)["memoryBytes"], ncpu: kit.dockerVm.ncpu } } as ConditionValues;
  });
  const [first] = each as [ConditionValues];
  for (const name of CONDITION_NAMES) {
    if (!each.every((values) => same(values[name], first[name]))) throw new ScoreError(`The runs without framing do not agree on ${name}: the expected value cannot be read`);
  }
  return first;
}

function checkReading(text: string, what: string): ConditionsReading {
  const reading = parse(text, what) as unknown as ConditionsReading;
  if (reading.format !== CONDITIONS_FORMAT) throw new ScoreError(`${what} is in format ${String(reading.format)}, where ${CONDITIONS_FORMAT} is expected`);
  if (!Array.isArray(reading.conditions)) throw new ScoreError(`${what} gives no conditions`);
  const names = reading.conditions.map(({ name }) => name);
  if (canonical(names.toSorted()) !== canonical([...CONDITION_NAMES].toSorted())) throw new ScoreError(`${what} gives the conditions ${names.join(", ")}, where ${CONDITION_NAMES.join(", ")} are read`);
  return reading;
}

const valuesOf = (reading: ConditionsReading, field: "expected" | "found"): Partial<ConditionValues> => Object.fromEntries(reading.conditions.flatMap((entry) => (entry[field] === undefined ? [] : [[entry.name, entry[field]]])));

// La catégorie d'un relevé, refaite sur ses valeurs trouvées et sur les refus
// de la passerelle de sa sonde.
export function readingCategory(reading: ConditionsReading, expected: ConditionValues, refusals: readonly string[] = []): ReadingCategory {
  const found = valuesOf(reading, "found");
  const differing = CONDITION_NAMES.filter((name) => found[name] !== undefined && !same(found[name], expected[name]));
  if (differing.some((name) => !NOT_A_DEVIATION.includes(name))) return "deviation";
  if (refusals.length > 0 || differing.length > 0 || CONDITION_NAMES.some((name) => found[name] === undefined)) return "unverified";
  return "conforming";
}

const deviations = (reading: ConditionsReading, expected: ConditionValues) => {
  const found = valuesOf(reading, "found");
  return CONDITION_NAMES.filter((name) => !NOT_A_DEVIATION.includes(name) && found[name] !== undefined && !same(found[name], expected[name]));
};

// Un lancement d'une configuration cadrée : un run, en N ou substitué, ou un
// relevé d'interruption ; son relevé et les journaux qu'il cite.
export interface FramedLaunch {
  path: string;
  kind: "run" | "interruption";
  // agent-run.json ou interruption.json ; absent, le lancement est refusé.
  record?: string;
  gateway?: string;
  conditions?: string;
  probeGateway?: string;
}

export interface ConditionsCampaign {
  kit: KitCampaign;
  framed: { id: string; tool: string; launches: FramedLaunch[]; substituted: string[] }[];
  plain: { id: string; tool: string; runs: { path: string; record?: string; gateway?: string }[] }[];
  // Les relevés refusés de results/conditions/, lus au commit qui les ajoute,
  // avec les commits qui les touchent ensuite ; et ceux que liste la campagne.
  refused: { path: string; configuration: string; text: string; probeGateway?: string; addedIn: string; rewrittenIn: string[] }[];
  listed: readonly string[];
  // L'historique (relecture Gemini de #333, bloquant 2) : G2, l'ordre des
  // commits et les fichiers supprimés de results/conditions/.
  secondFreeze: string;
  isAncestor: (ancestor: string, descendant: string) => boolean;
  deleted: readonly string[];
}

// Les valeurs du modèle et du niveau de service, relues dans le journal de la
// sonde, à l'empreinte que cite le relevé.
// Le journal porte son nom, et la ligne 1 les règles de la passerelle des
// runs (revue Gemini de #333).
function probeValues(reading: ConditionsReading, text: string | undefined, what: string, expected: ConditionValues, read: (gateway: string, expected: ConditionValues) => Partial<ConditionValues> = servedConditions): Partial<ConditionValues> {
  const ref = reading.probe?.gateway;
  if (ref === undefined) return {};
  if (ref.file !== PROBE_GATEWAY_FILE) throw new ScoreError(`${what} cites ${String(ref.file)} as the log of its probe, where ${PROBE_GATEWAY_FILE} is expected`);
  if (text === undefined || cited(sha256(text)) !== ref.digest) throw new ScoreError(`${what} cites ${ref.file} with digest ${ref.digest}, which the file does not have`);
  const first = lines(text)[0];
  if (first?.["kind"] !== "started" || !same(first["rules"], expected.gatewayRules)) throw new ScoreError(`${what}: the log of its probe runs with gateway rules ${canonical(first?.["rules"])}, where the runs without framing have ${canonical(expected.gatewayRules)}`);
  return read(text, expected);
}

export function checkCampaignConditions(campaign: ConditionsCampaign): void {
  const listed = [...campaign.listed].toSorted();
  const held = campaign.refused.map(({ path }) => path).toSorted();
  if (canonical(listed) !== canonical(held)) throw new ScoreError(`The campaign lists the refused readings ${listed.length === 0 ? "none" : listed.join(", ")}, where results/conditions/ holds ${held.length === 0 ? "none" : held.join(", ")}`);
  // Un relevé refusé s'écrit une fois, après G2, et ne quitte jamais
  // l'historique (relecture Gemini de #333, bloquant 2).
  if (campaign.deleted.length > 0) throw new ScoreError(`The history deletes ${campaign.deleted.join(", ")}: a reading of conditions never leaves the history`);
  for (const { path, addedIn, rewrittenIn } of campaign.refused) {
    if (addedIn === campaign.secondFreeze || !campaign.isAncestor(campaign.secondFreeze, addedIn)) throw new ScoreError(`${path} is added in ${addedIn}, which does not follow the second freeze ${campaign.secondFreeze}`);
    if (rewrittenIn.length > 0) throw new ScoreError(`${path} is rewritten in ${rewrittenIn.join(", ")}: a reading of conditions is written once`);
  }

  // Rien d'examiné n'est jamais réussi (revue de #310).
  if (campaign.framed.length === 0) throw new ScoreError("The campaign has no framed configuration: its conditions are not evaluable");
  const expectedOf = new Map<string, ConditionValues>();
  for (const { id, tool, launches, substituted } of campaign.framed) {
    if (launches.length === 0) throw new ScoreError(`Configuration ${id} has no launch: its conditions are not evaluable`);
    if (substituted.length > 0) throw new ScoreError(`Configuration ${id} has a substituted run (${substituted.join(", ")}): the served model changed, a deviation that closes the reuse of the runs without framing`);
    const plains = campaign.plain.filter((entry) => entry.tool === tool);
    if (plains.length > 1) throw new ScoreError(`Configuration ${id} has ${plains.length} configurations without framing of ${tool}: ${plains.map((entry) => entry.id).join(", ")}`);
    const plain = plains[0];
    if (plain === undefined) throw new ScoreError(`Configuration ${id} has no configuration without framing of ${tool}: its conditions have no expected values`);
    const expected = expectedConditions(plain.runs, campaign.kit);
    expectedOf.set(id, expected);
    for (const launch of launches) checkLaunch(id, launch, expected);
  }

  for (const { path, configuration, text, probeGateway } of campaign.refused) {
    const expected = expectedOf.get(configuration);
    if (expected === undefined) throw new ScoreError(`${path} is a reading of ${configuration}, which is not a framed configuration of the campaign`);
    const reading = checkReading(text, `${path}/${CONDITIONS_FILE}`);
    if (reading.configuration !== configuration) throw new ScoreError(`${path} is a reading of configuration ${reading.configuration}, where ${configuration} is expected`);
    expectations(reading, expected, path);
    const probe = probeValues(reading, probeGateway, path, expected, refusedServedConditions);
    const foundValues = valuesOf(reading, "found");
    // Avec une sonde, ses valeurs sont exactement celles trouvées : sans
    // réponse 200, aucune (revue Gemini de #333).
    if (reading.probe !== undefined) {
      for (const name of PROBE_CONDITIONS) {
        const value = foundValues[name];
        if (!same(value, probe[name])) throw new ScoreError(`${path}: the reading gives ${name} ${value === undefined ? "none" : canonical(value)}, where its probe shows ${probe[name] === undefined ? "none" : canonical(probe[name])}`);
      }
    }
    const category = readingCategory(reading, expected, reading.probe === undefined ? [] : refusedRequests(probeGateway ?? ""));
    if (category === "deviation") throw new ScoreError(`${path} is a deviation (${deviations(reading, expected).join(", ")}): the reuse of the runs without framing is closed for the campaign`);
    if (category === "conforming") throw new ScoreError(`${path} is a refused reading whose values all conform: the comparison of agent-run is wrong`);
    if (reading.outcome !== category) throw new ScoreError(`${path} says ${String(reading.outcome)}, where its values make it ${category}`);
    // Non vérifiée sans sonde : seulement si agent-run s'est arrêté avant elle,
    // sur une condition absente (contrat de S3, spec 07). Si toutes les
    // conditions lues avant la sonde sont là et conformes, ou si le relevé
    // donne une valeur de la sonde, le score relit la sonde sans croire le
    // relevé (revue Gemini de #333).
    const before = CONDITION_NAMES.filter((name) => !PROBE_CONDITIONS.includes(name));
    const complete = before.every((name) => foundValues[name] !== undefined && same(foundValues[name], expected[name]));
    const told = PROBE_CONDITIONS.some((name) => foundValues[name] !== undefined);
    if (reading.probe === undefined && (complete || told)) throw new ScoreError(`${path} is unverified without the log of its probe: not evaluable`);
  }
}

// Les valeurs attendues du relevé sont celles que le score recalcule.
function expectations(reading: ConditionsReading, expected: ConditionValues, what: string): void {
  const given = valuesOf(reading, "expected");
  for (const name of CONDITION_NAMES) {
    if (!same(given[name], expected[name])) throw new ScoreError(`${what}: the reading expects ${name} ${canonical(given[name])}, where the runs without framing give ${canonical(expected[name])}`);
  }
}

function checkLaunch(configuration: string, launch: FramedLaunch, expected: ConditionValues): void {
  const what = launch.path;
  const name = launch.path.split("/").at(-1) as string;
  if (launch.record === undefined) throw new ScoreError(`${what} has no record of its launch`);
  const record = parse(launch.record, `${what}: its record`);
  const ref = record["conditions"] as { file?: unknown; digest?: unknown } | undefined;
  if (ref === undefined || launch.conditions === undefined) throw new ScoreError(`${what} has no reading of its conditions`);
  if (ref.file !== CONDITIONS_FILE || ref.digest !== cited(sha256(launch.conditions))) throw new ScoreError(`${what} cites ${String(ref.file)} with digest ${String(ref.digest)}, which its reading of conditions does not have`);
  const reading = checkReading(launch.conditions, `${what}/${CONDITIONS_FILE}`);
  if (reading.configuration !== configuration) throw new ScoreError(`${what} is a reading of configuration ${reading.configuration}, where ${configuration} is expected`);
  if (reading.launch !== name) throw new ScoreError(`${what} is a reading of ${reading.launch}, where ${name} is expected`);
  expectations(reading, expected, what);
  const found = valuesOf(reading, "found");
  if (reading.outcome !== "conforming") throw new ScoreError(`${what}: the reading of its conditions says ${String(reading.outcome)}: only a conforming reading lets a launch go`);
  for (const condition of CONDITION_NAMES) {
    if (!same(found[condition], expected[condition])) throw new ScoreError(`${what}: the reading of its conditions says conforming, and ${condition} is ${canonical(found[condition])}, where ${canonical(expected[condition])} is expected`);
  }
  const refusals = refusedRequests(launch.probeGateway ?? "");
  if (refusals.length > 0) throw new ScoreError(`${what}: the gateway refused a request of its probe (${refusals.join("; ")}): the reading is unverified, never conforming`);
  // Ce que le lancement dit de lui-même, et ce que la sonde a servi : un run
  // le dit en entier, un relevé d'interruption ce qu'il porte.
  const own = { ...recordConditions(record, launch.gateway), ...probeValues(reading, launch.probeGateway, what, expected) };
  for (const condition of CONDITION_NAMES) {
    const value = own[condition];
    if (value === undefined) {
      if (launch.kind === "run" || PROBE_CONDITIONS.includes(condition)) throw new ScoreError(`${what}: its record or its probe gives no ${condition}, which the reading says it found`);
      continue;
    }
    if (!same(value, found[condition])) throw new ScoreError(`${what}: the reading gives ${condition} ${canonical(found[condition])}, where the launch shows ${canonical(value)}`);
  }
}
