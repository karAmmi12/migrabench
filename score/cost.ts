// Coût d'un run (PROTOCOL.md, « Coût » ; #225) : durées, jetons et coût
// déclaré par l'outil, relevés dans le journal de l'agent versionné dans la
// provenance du candidat (ADR 0010). Un relevé, jamais un verdict : sans
// référence (ADR 0011), le legacy n'ayant pas d'agent.
//
// Un lecteur par outil, chacun écrit sur la documentation de son outil et sur
// un vrai journal. Un outil sans lecteur, un journal absent, illisible ou
// d'un autre format, une valeur absente : « non mesuré », avec sa raison,
// jamais 0 ni une valeur déduite. Gemini CLI et Codex CLI (le troisième
// outil, docs/etat-de-l-art.md) n'auront leur lecteur qu'une fois le journal
// d'une vraie exécution versionné.
//
// Les corrections humaines, elles, viennent de l'historique Git du candidat
// (règle 5 de PROTOCOL.md, score/declaration-git.ts).
//
// Fonctions pures, sur un journal et un historique déjà lus.
import { cited, sha256 } from "../shared/digest.ts";

// Valeurs relevées dans un journal, dans l'ordre d'affichage. `outputTokens`
// compte déjà `thinkingTokens`. `declaredCostUsd` est le montant que l'outil
// déclare, une estimation de sa part, pas une facture.
export const JOURNAL_COST_KEYS = ["durationMs", "durationApiMs", "inputTokens", "cacheCreationTokens", "cacheReadTokens", "outputTokens", "thinkingTokens", "declaredCostUsd"] as const;
export type JournalCostKey = (typeof JOURNAL_COST_KEYS)[number];

// Valeurs du coût d'un run : celles du journal, et les corrections humaines.
export const COST_KEYS = [...JOURNAL_COST_KEYS, "humanCorrections"] as const;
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
// - `missing-field` : la ligne de résultat ne porte pas la valeur.
export type CostReason = "unknown-format" | "no-journal" | "unreadable" | "no-result" | "unfinished" | "zeroed" | "several-results" | "missing-field";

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

interface JournalReader {
  // Nom du journal dans la provenance du candidat.
  file: string;
  read(lines: readonly Line[]): Reading;
}

export type Line = Record<string, unknown>;

const READERS: ReadonlyMap<string, JournalReader> = new Map([["claude-code", { file: "session.jsonl", read: claudeCode }]]);

// Nom du journal d'un outil ; `undefined` sans lecteur.
export function journalName(tool: string): string | undefined {
  return READERS.get(tool)?.file;
}

export function agentCost(tool: string, journal: JournalFile): AgentCost {
  const reader = READERS.get(tool);
  if (reader === undefined) return { tool, values: {}, notMeasured: ["unknown-format"] };
  const { path, text } = journal;
  if (text === undefined) return { tool, values: {}, notMeasured: ["no-journal"] };
  const read = { path, digest: cited(sha256(text)) };
  const lines = jsonLines(text);
  if (lines === undefined) return { tool, journal: read, values: {}, notMeasured: ["unreadable"] };
  return { tool, journal: read, ...reader.read(lines) };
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
