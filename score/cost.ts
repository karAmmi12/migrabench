// Coût d'un run (PROTOCOL.md, « Coût » ; #225) : durées, jetons et coût
// déclaré par l'outil, relevés dans le journal de l'agent versionné dans la
// provenance du candidat (ADR 0010). Un relevé, jamais un verdict : sans
// référence (ADR 0011), le legacy n'ayant pas d'agent.
//
// Un lecteur par outil, chacun écrit sur la documentation de son outil et sur
// un vrai journal. Un outil sans lecteur, un journal absent, illisible ou
// d'un autre format, une valeur absente : « non mesuré », avec sa raison,
// jamais 0 ni une valeur déduite. Le lecteur de Codex CLI (#236) est écrit sur
// une vraie sortie de la sonde derrière la passerelle, puis sur le journal du
// run de contrôle hors campagne (tests/score/codex-real-run.test.ts) : en
// local, les jetons viennent du journal de la passerelle, qui fait foi. Ceux
// d'Antigravity CLI aussi, quel que soit son accès (ADR 0013).
//
// Les corrections humaines, elles, viennent de l'historique Git du candidat
// (règle 5 de PROTOCOL.md, score/declaration-git.ts).
//
// Fonctions pures, sur un journal et un historique déjà lus.
import { cited, sha256 } from "../shared/digest.ts";
import { generates } from "./model-routes.ts";
import { served } from "./session-models.ts";

// Valeurs relevées dans un journal, dans l'ordre d'affichage. `outputTokens`
// compte déjà `thinkingTokens`. `declaredCostUsd` est le montant que l'outil
// déclare, une estimation de sa part, pas une facture.
export const JOURNAL_COST_KEYS = ["durationMs", "durationApiMs", "inputTokens", "cacheCreationTokens", "cacheReadTokens", "outputTokens", "thinkingTokens", "declaredCostUsd"] as const;
export type JournalCostKey = (typeof JOURNAL_COST_KEYS)[number];

// Valeurs du coût d'un run : celles du journal, et les corrections humaines.
// `declaredDurationMs` : pour un run d'agent-run, la durée comparée est celle
// que mesure le banc, et la durée que l'outil déclare passe à part, à titre
// d'information (#236, D4, score/tool-profile.ts).
export const COST_KEYS = [...JOURNAL_COST_KEYS, "declaredDurationMs", "humanCorrections"] as const;
export type CostKey = (typeof COST_KEYS)[number];

// Pourquoi une valeur n'est pas mesurée :
// - `unknown-format` : outil sans lecteur, ou journal d'un autre format ;
// - `no-journal` : aucun journal versionné au chemin attendu ;
// - `unreadable` : une ligne n'est pas un objet JSON ;
// - `no-result` : aucune ligne de résultat (lancement interrompu) ;
// - `unfinished` : l'agent a travaillé après la dernière ligne de résultat ;
// - `zeroed` : résultat d'un plantage, aux coûts remis à zéro ;
// - `several-results` : plusieurs lignes de résultat, les durées ne se
//   relèvent pas ;
// - `missing-field` : le journal ne porte pas la valeur ;
// - `inconsistent-usage` : les comptes d'une requête se contredisent ;
// - `local-usage-missing` : usage tout à zéro après des sorties (#236, D2) ;
// - `zero-unconfirmed` : un compte à zéro que rien ne confirme ;
// - `input-scope-unknown` : le journal ne dit pas si l'entrée compte le cache ;
// - `not-exposed` : l'outil n'a pas la clé ;
// - `no-gateway-log` : les jetons se lisent dans le journal de la passerelle,
//   qui n'est pas donné.
export type CostReason = "no-gateway-log" | "unknown-format" | "no-journal" | "unreadable" | "no-result" | "unfinished" | "zeroed" | "several-results" | "missing-field" | "inconsistent-usage" | "local-usage-missing" | "zero-unconfirmed" | "input-scope-unknown" | "not-exposed";

export interface AgentCost {
  // Outil nommé par la configuration ou la démonstration.
  tool: string;
  // Le journal lu : son chemin au dépôt et son empreinte.
  journal?: { path: string; digest: string };
  toolVersion?: string;
  // Base du prix que l'outil dit appliquer, par modèle (`list` : prix public).
  costBasis?: string[];
  values: Partial<Record<JournalCostKey, number>>;
  // Vide quand toutes les valeurs sont relevées.
  notMeasured: CostReason[];
}

// Le coût d'un run : ce que dit son journal, et ses corrections humaines.
export interface RunCost extends Omit<AgentCost, "values"> {
  values: Partial<Record<CostKey, number>>;
  // Commits de correction (ADR 0010), absents quand l'historique n'est pas lu.
  corrections?: string[];
}

export function runCost(agent: AgentCost, corrections?: readonly string[]): RunCost {
  if (corrections === undefined) return agent;
  return { ...agent, corrections: [...corrections], values: { ...agent.values, humanCorrections: corrections.length } };
}

// Coût d'un run dont l'appelant n'a donné aucun journal.
export const UNREAD_COST: RunCost = { tool: "unread", values: {}, notMeasured: ["no-journal"] };

// Journal attendu au chemin `path` ; `text` absent quand il n'y est pas.
export interface JournalFile {
  path: string;
  text?: string;
}

interface Reading {
  toolVersion?: string;
  costBasis?: string[];
  values: AgentCost["values"];
  notMeasured: CostReason[];
}

// Ce qui accompagne le journal d'un outil : son mode d'accès, et le journal de
// la passerelle du banc, lu pour un accès local (#236) et pour Antigravity CLI.
export interface CostContext {
  access?: "subscription" | "api-key" | "local";
  gateway?: string;
}

interface JournalReader {
  // Nom du journal dans la provenance du candidat.
  file: string;
  // Journal qui n'est qu'un témoin : une ligne illisible est passée, au lieu
  // d'effacer ce que la passerelle a vu (comme score/session-models.ts).
  byLine?: true;
  read(lines: readonly Line[], context: CostContext): Reading;
}

export type Line = Record<string, unknown>;

const READERS: ReadonlyMap<string, JournalReader> = new Map([
  ["claude-code", { file: "session.jsonl", read: claudeCode }],
  ["codex-cli", { file: "session.jsonl", read: codex }],
  ["antigravity-cli", { file: "session.jsonl", byLine: true, read: antigravity }],
]);

// Nom du journal d'un outil ; `undefined` sans lecteur.
export function journalName(tool: string): string | undefined {
  return READERS.get(tool)?.file;
}

export function agentCost(tool: string, journal: JournalFile, context: CostContext = {}): AgentCost {
  const reader = READERS.get(tool);
  if (reader === undefined) return { tool, values: {}, notMeasured: ["unknown-format"] };
  const { path, text } = journal;
  if (text === undefined) return { tool, values: {}, notMeasured: ["no-journal"] };
  const read = { path, digest: cited(sha256(text)) };
  const lines = reader.byLine ? text.split("\n").flatMap((line) => jsonLines(line) ?? []) : jsonLines(text);
  if (lines === undefined) return { tool, journal: read, values: {}, notMeasured: ["unreadable"] };
  return { tool, journal: read, ...reader.read(lines, context) };
}

// Une ligne, un objet JSON ; `undefined` dès qu'une ligne n'en est pas un :
// un journal en partie lisible donnerait un coût partiel.
export function jsonLines(text: string): Line[] | undefined {
  const lines: Line[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (!isObject(parsed)) return undefined;
      lines.push(parsed);
    } catch {
      return undefined;
    }
  }
  return lines;
}

function isObject(value: unknown): value is Line {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Un nombre relevé : fini et positif ou nul.
function amount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

// Claude Code, flux `claude -p --output-format stream-json`. Documentation
// consultée le 03/12 : code.claude.com/docs/en/headless,
// /agent-sdk/cost-tracking et /agent-sdk/typescript (`SDKResultMessage`,
// `ModelUsage`) ; vrai journal : provenance du candidat d'essai (2.1.332).
//
// - `total_cost_usd` et `modelUsage` comptent tous les appels, sous-agents
//   compris, et sont cumulés d'une ligne `result` à la suivante : la dernière
//   fait foi. `usage` ignore les sous-agents : il n'est jamais lu.
// - `outputTokens` compte déjà `thinkingTokens`.
// - La portée de `duration_ms` quand il y a plusieurs lignes `result` n'est
//   pas documentée : les durées ne sont alors pas relevées.
// - Un plantage peut écrire un `error_during_execution` aux coûts nuls.
function claudeCode(lines: readonly Line[]): Reading {
  const init = lines.find((line) => line["type"] === "system" && line["subtype"] === "init");
  const toolVersion = init?.["claude_code_version"];
  if (typeof toolVersion !== "string") return { values: {}, notMeasured: ["unknown-format"] };
  const nothing = (reason: CostReason): Reading => ({ toolVersion, values: {}, notMeasured: [reason] });

  const results = lines.filter((line) => line["type"] === "result");
  const result = results.at(-1);
  if (result === undefined) return nothing("no-result");
  if (lines.slice(lines.lastIndexOf(result) + 1).some(opensOrContinuesTurn)) return nothing("unfinished");

  const models: unknown[] = isObject(result["modelUsage"]) ? Object.values(result["modelUsage"]) : [];
  // Somme sur les modèles, absente si l'un d'eux ne porte pas le compte.
  const tokens = (field: string): number | undefined => {
    const counts = models.map((model) => (isObject(model) ? amount(model[field]) : undefined));
    return counts.length > 0 && counts.every((count) => count !== undefined) ? counts.reduce((sum: number, count) => sum + (count as number), 0) : undefined;
  };
  const several = results.length > 1;
  const found: Record<JournalCostKey, number | undefined> = {
    durationMs: several ? undefined : amount(result["duration_ms"]),
    durationApiMs: several ? undefined : amount(result["duration_api_ms"]),
    inputTokens: tokens("inputTokens"),
    cacheCreationTokens: tokens("cacheCreationInputTokens"),
    cacheReadTokens: tokens("cacheReadInputTokens"),
    outputTokens: tokens("outputTokens"),
    thinkingTokens: tokens("thinkingTokens"),
    declaredCostUsd: amount(result["total_cost_usd"]),
  };
  if (result["subtype"] === "error_during_execution" && !found.declaredCostUsd) return nothing("zeroed");

  const values = Object.fromEntries(Object.entries(found).filter(([, value]) => value !== undefined)) as Reading["values"];
  const durations: JournalCostKey[] = ["durationMs", "durationApiMs"];
  const missing = JOURNAL_COST_KEYS.some((key) => values[key] === undefined && !(several && durations.includes(key)));
  const costBasis = [...new Set(models.flatMap((model) => (isObject(model) && typeof model["costBasis"] === "string" ? [model["costBasis"]] : [])))].sort();
  return {
    toolVersion,
    ...(costBasis.length === 0 ? {} : { costBasis }),
    values,
    notMeasured: [...(several ? (["several-results"] as const) : []), ...(missing ? (["missing-field"] as const) : [])],
  };
}

// Après une ligne `result`, un nouveau tour s'ouvre par `system` `init` ou se
// poursuit par un message : le bilan ne le compte pas.
function opensOrContinuesTurn(line: Line): boolean {
  const type = line["type"];
  return type === "assistant" || type === "user" || type === "stream_event" || (type === "system" && line["subtype"] === "init");
}

// Codex en local (#236, run de contrôle hors campagne 20261206T132247Z) : les
// jetons sont la somme des requêtes que la passerelle a vues servies en entier,
// pas le total du journal de l'outil, qui compte aussi des requêtes non
// terminées. Sens relevés sur ce run : `input_tokens` compte le cache lu (le
// journal d'Ollama donne, requête par requête, le même prompt et le même cache),
// `output_tokens` compte la réflexion (des réponses ont plus de jetons que
// d'octets hors réflexion). Le fournisseur local ne renseigne ni la réflexion,
// que le journal montre, ni les écritures en cache, que la passerelle n'a pas.
function codexLocal(gateway: string | undefined): Reading {
  const requests = gateway === undefined ? undefined : jsonLines(gateway);
  if (requests === undefined) return { values: {}, notMeasured: [gateway === undefined ? "no-gateway-log" : "unreadable"] };
  const calls = served(requests);
  if (calls.length === 0) return { values: {}, notMeasured: ["no-result"] };
  const usage = calls.map((call) => (isObject(call["usage"]) ? call["usage"] : {}));
  const sum = (read: (one: Record<string, unknown>) => unknown) => usage.map((one) => amount(read(one)));
  const total = (counts: (number | undefined)[]) => (counts.every((count) => count !== undefined) ? (counts as number[]).reduce((a, b) => a + b, 0) : undefined);
  const details = (one: Record<string, unknown>, field: string) => (isObject(one["input_tokens_details"]) ? one["input_tokens_details"][field] : undefined);
  const input = total(sum((one) => one["input_tokens"]));
  const cached = total(sum((one) => details(one, "cached_tokens")));
  const output = total(sum((one) => one["output_tokens"]));
  const values: Reading["values"] = {};
  if (input !== undefined && cached !== undefined && input >= cached && input - cached > 0) values.inputTokens = input - cached;
  if (cached !== undefined && cached > 0) values.cacheReadTokens = cached;
  if (output !== undefined && output > 0) values.outputTokens = output;
  const complete = input !== undefined && cached !== undefined && output !== undefined;
  return { values, notMeasured: [...(complete ? [] : (["missing-field"] as const)), "local-usage-missing", "not-exposed"] };
}

// Codex CLI, flux `codex exec --json` (0.174.0 : `exec/src/exec_events.rs`,
// `event_processor_with_jsonl_output.rs` ; vraie sortie : tests/fixtures/
// probe236-0.174.0/). `turn.completed.usage` reprend le total cumulé du fil :
// le dernier fait foi. Le flux ne porte ni version, ni durée, ni montant.
// `input_tokens` n'est pas relevé : le flux ne dit pas si le cache lu y est
// compris, à trancher sur le journal du run de contrôle.
function codex(lines: readonly Line[], context: CostContext): Reading {
  if (!lines.some((line) => line["type"] === "thread.started")) return { values: {}, notMeasured: ["unknown-format"] };
  if (context.access === "local") return codexLocal(context.gateway);
  const nothing = (reason: CostReason): Reading => ({ values: {}, notMeasured: [reason] });
  const completed = lines.filter((line) => line["type"] === "turn.completed");
  const last = completed.at(-1);
  if (last === undefined) return nothing("no-result");
  if (lines.slice(lines.lastIndexOf(last) + 1).some((line) => line["type"] === "turn.started" || String(line["type"]).startsWith("item."))) return nothing("unfinished");
  const usage = isObject(last["usage"]) ? last["usage"] : {};
  const fields = { cacheReadTokens: "cached_input_tokens", cacheCreationTokens: "cache_write_input_tokens", outputTokens: "output_tokens", thinkingTokens: "reasoning_output_tokens" } as const;
  const counts = Object.entries(fields).map(([key, field]) => [key as JournalCostKey, amount(usage[field])] as const);
  const produced = lines.some((line) => line["type"] === "item.completed" && isObject(line["item"]) && line["item"]["type"] !== "error");
  if (produced && amount(usage["input_tokens"]) === 0 && counts.every(([, count]) => count === 0)) return { values: {}, notMeasured: ["local-usage-missing", "not-exposed"] };
  const values = Object.fromEntries(counts.filter(([, count]) => count !== undefined && count > 0)) as Reading["values"];
  const reasons: CostReason[] = [...(counts.some(([, count]) => count === undefined) ? (["missing-field"] as const) : []), ...(counts.some(([, count]) => count === 0) ? (["zero-unconfirmed"] as const) : []), "input-scope-unknown", "not-exposed"];
  return { values, notMeasured: reasons };
}

// Antigravity CLI (#235, ADR 0013), écrit sur le run de contrôle
// 20261206T220439Z (tests/score/antigravity-real-run.test.ts). Les jetons sont
// la somme des requêtes de génération que la passerelle a vues servies en
// entier : elle lit l'usage dans la réponse du fournisseur, que l'agent ne peut
// pas écrire, et aucune ligne du journal de l'outil ne les efface.
//
// Sens, de `UsageMetadata` dans google/ai/generativelanguage/v1beta/
// generative_service.proto (googleapis/googleapis, commit fe63159, lu le
// 08/12) : `promptTokenCount` compte le cache lu. Le message est en proto3 et
// `cached_content_token_count` est un `int32` sans présence explicite : au
// format JSON (https://protobuf.dev/programming-guides/json/, lue le 08/12),
// son zéro est omis. Un compte de cache absent d'un usage complet vaut donc
// zéro. La composition de `totalTokenCount`, réflexion comprise, que le
// commentaire du .proto ne dit pas, vient de
// https://aistudio.google.com/api-reference/generate-content (lue le 07/12),
// aucun outil du fournisseur n'étant relayé. Limite : sans
// `cachedContentTokenCount` ni `cacheTokensDetails`, rien ne distingue un cache
// à zéro d'un compte perdu, et `totalTokenCount`, qui compte le prompt entier,
// ne peut pas le confirmer.
//
// Le bilan de l'outil, sur ce run, donne les mêmes comptes, entrée hors
// cache. Du journal de l'outil ne vient que sa durée déclarée, une valeur de la
// sortie de l'agent, jamais comparée. La durée d'appel au modèle vient de la
// passerelle, par le lecteur du modèle (score/gateway-models.ts). Ni écritures
// en cache, ni montant.
function antigravity(lines: readonly Line[], { gateway }: CostContext): Reading {
  const nothing = (reason: CostReason): Reading => ({ values: {}, notMeasured: [reason] });
  if (gateway === undefined) return nothing("no-gateway-log");
  const log = jsonLines(gateway);
  if (log === undefined) return nothing("unreadable");
  const usage = log
    .filter((line) => line["kind"] === "request" && line["allowed"] === true && line["status"] === 200 && line["completed"] === true && generates(line["path"]))
    .map((line) => (isObject(line["usage"]) ? line["usage"] : {}));
  if (usage.length === 0) return nothing("no-result");

  const reasons = new Set<CostReason>();
  const values = { ...declaredDuration(lines, reasons), ...geminiTokens(usage, reasons) };
  return { values, notMeasured: [...reasons, "not-exposed"] };
}

// La durée du bilan de l'outil, quand le journal en porte un seul.
function declaredDuration(lines: readonly Line[], reasons: Set<CostReason>): Reading["values"] {
  const none = (reason: CostReason) => {
    reasons.add(reason);
    return {};
  };
  if (!lines.some((line) => line["event"] === "init")) return none("unknown-format");
  const results = lines.filter((line) => line["event"] === "result");
  if (results.length !== 1) return none(results.length === 0 ? "no-result" : "several-results");
  const result = results[0]?.["result"];
  const seconds = isObject(result) ? amount(result["duration_seconds"]) : undefined;
  if (seconds === undefined) return none("missing-field");
  const durationMs = Math.round(seconds * 1000);
  return durationMs === 0 ? none("zero-unconfirmed") : { durationMs };
}

// Les jetons des requêtes servies. Une somme à laquelle manque une requête
// n'est pas une mesure : sans `promptTokenCount` et `totalTokenCount` partout,
// aucun jeton n'est relevé. Un autre compte absent d'une réponse vaut zéro, le
// total devant le confirmer pour les candidats et la réflexion ; un détail du
// cache sans son compte, lui, se contredit.
function geminiTokens(usage: readonly Line[], reasons: Set<CostReason>): Reading["values"] {
  const optional = (one: Line, field: string) => (one[field] === undefined ? 0 : amount(one[field]));
  const requests = usage.map((one) => ({
    prompt: amount(one["promptTokenCount"]),
    total: amount(one["totalTokenCount"]),
    cached: optional(one, "cachedContentTokenCount"),
    candidates: optional(one, "candidatesTokenCount"),
    thoughts: optional(one, "thoughtsTokenCount"),
    // Les deux comptes de sortie sont écrits : un total qui diffère les
    // contredit, au lieu de signaler un compte absent.
    written: one["candidatesTokenCount"] !== undefined && one["thoughtsTokenCount"] !== undefined,
  }));
  const values: Reading["values"] = {};
  type Request = (typeof requests)[number];
  const sum = (read: (one: Request) => number | undefined) => requests.reduce((total, one) => total + (read(one) as number), 0);
  const publish = (key: JournalCostKey, value: number) => {
    if (value === 0) reasons.add("zero-unconfirmed");
    else values[key] = value;
  };
  if (requests.some((one) => one.prompt === undefined || one.total === undefined)) {
    reasons.add("missing-field");
    return values;
  }

  // Le cache lu, puis l'entrée, qui n'est connue que s'il l'est. Sans aucune
  // réponse qui le dise, la part du prompt hors cache est inconnue.
  if (usage.some((one) => one["cacheTokensDetails"] !== undefined && one["cachedContentTokenCount"] === undefined)) reasons.add("inconsistent-usage");
  else if (usage.every((one) => one["cachedContentTokenCount"] === undefined) || requests.some((one) => one.cached === undefined)) reasons.add("missing-field");
  else if (requests.some((one) => (one.cached as number) > (one.prompt as number))) reasons.add("inconsistent-usage");
  else {
    const cached = sum((one) => one.cached);
    publish("cacheReadTokens", cached);
    if (cached > 0) publish("inputTokens", sum((one) => one.prompt) - cached);
  }

  // La sortie et la réflexion, quand chaque total les confirme. Un total à zéro
  // sur une réponse servie ne confirme rien.
  const unconfirmed = requests.filter((one) => one.candidates === undefined || one.thoughts === undefined || one.total !== (one.prompt as number) + one.candidates + one.thoughts);
  if (unconfirmed.length > 0) reasons.add(unconfirmed.every((one) => one.written) ? "inconsistent-usage" : "missing-field");
  else if (requests.some((one) => one.total === 0)) reasons.add("zero-unconfirmed");
  else {
    const output = sum((one) => one.candidates) + sum((one) => one.thoughts);
    publish("outputTokens", output);
    // La réflexion est une part de la sortie : elle ne se relève qu'avec elle.
    if (output > 0) values.thinkingTokens = sum((one) => one.thoughts);
  }
  return values;
}
