// Modèles et effort relevés dans le journal de l'agent, et constat « modèle
// substitué » (spec de l'étape 6, « Configuration `configuration/2` » ; revue
// de conception de #233, validée par Karim le 04/12) :
//
// - C1 (corrigé) : le modèle du run est celui de la session et de chaque
//   message du fil principal ; il doit être le modèle déclaré. Les modèles
//   des sous-agents et des tâches annexes doivent être dans la liste des
//   modèles annexes déclarés par la configuration, relevée sur le run de
//   contrôle : aucun seuil de part de jetons. La part des jetons de sortie
//   des modèles annexes est relevée pour le profil.
// - C2 : l'effort est confronté à la déclaration quand le journal l'écrit ;
//   sinon il n'est ni conforme ni substitué (`effortChecked: false`).
// - C3 : identifiants comparés à l'égalité exacte, sans table d'alias.
// - C4 : un journal illisible, sans modèle, ou d'un outil sans lecteur : le
//   contrôle n'a rien examiné, refus (ScoreError).
//
// Le constat se fait sur le journal, jamais sur le résultat.
//
// #236 et #256 : pour un accès local et pour un outil au relais, ce journal est
// celui de la passerelle du banc (score/gateway-models.ts) ; celui de l'outil
// n'est qu'un témoin. C1 à C4 valent pour le journal qui fait foi.
//
// Fonctions pures, sur un journal déjà lu.
import { jsonLines, type Line } from "./cost.ts";
import { type GatewayCalls, gatewaySession, relayStart, witness } from "./gateway-models.ts";
import { ScoreError } from "./input.ts";

export interface SessionModels {
  // Modèles du fil principal, dans l'ordre d'apparition.
  main: string[];
  // Autres modèles : sous-agents, tâches annexes.
  annex: string[];
  // Jetons de sortie de tous les modèles, et des modèles annexes ; absents
  // sans bilan lisible (journal partiel).
  outputTokens?: { total: number; annex: number };
  // Absent quand le journal ne l'écrit pas.
  effort?: string;
  // Durée des appels au modèle, mesurée par la passerelle du banc.
  modelApiMs?: number;
  // Run au relais (#256) : les requêtes vues par la passerelle, et les modèles
  // que le journal de l'outil nomme sans qu'elle les ait servis.
  calls?: GatewayCalls;
  witness?: string[];
}

// Ce qu'un lecteur lit à côté du journal de l'outil (#236) : le mode d'accès
// et les modèles annexes déclarés, le journal de la passerelle du banc, écrit
// hors de portée de l'agent, et le fichier de session de l'outil.
export interface SessionContext {
  access?: "subscription" | "api-key" | "local";
  annexModels?: readonly string[];
  // Déclaration que lit un run au relais (#256).
  model?: string;
  apiModel?: string;
  servedModels?: readonly string[];
  gateway?: string;
  rollout?: string;
  // Journal de l'outil, écrit sur sa sortie d'erreur (#235).
  toolLog?: string;
}

export const GATEWAY_FILE = "gateway.jsonl";
export const ROLLOUT_FILE = "rollout.jsonl";
export const TOOL_LOG_FILE = "tool.log";

export interface DeclaredModels {
  model: string;
  annexModels: readonly string[];
  effort: string;
}

export interface Substitution {
  substituted: boolean;
  // Modèles relevés hors de la déclaration.
  models: string[];
  effortChecked: boolean;
  // Effort relevé, quand il diffère de la déclaration.
  effort?: string;
}

type ModelReader = (lines: readonly Line[], context: SessionContext) => SessionModels;

const READERS: ReadonlyMap<string, ModelReader> = new Map<string, ModelReader>([["codex-cli", codex]]);

// Les outils au relais de la passerelle (#256) : elle est la source de vérité
// de leur modèle, quel que soit l'accès. Pour chacun, les modèles que son
// journal nomme : le témoin secondaire.
const RELAYED: ReadonlyMap<string, (journal: string, context: SessionContext) => string[]> = new Map([
  ["claude-code", claudeCodeNames],
  ["antigravity-cli", antigravityNames],
]);

// Codex n'y est qu'en mode clé d'API (B7) : en local la passerelle fait foi
// autrement (#236), et l'abonnement ChatGPT reste en tunnel.
export function relayed(tool: string, access?: SessionContext["access"]): boolean {
  return RELAYED.has(tool) || (tool === "codex-cli" && access === "api-key");
}

export function sessionModels(tool: string, journal: string, context: SessionContext = {}): SessionModels {
  if (relayed(tool, context.access)) return relayedModels((RELAYED.get(tool) ?? codexNames)(journal, context), context);
  const reader = READERS.get(tool);
  if (reader === undefined) throw new ScoreError(`Tool ${tool} has no model reader: the model of its runs cannot be checked`);
  const lines = jsonLines(journal);
  if (lines === undefined) throw new ScoreError(`The journal of ${tool} is not readable: the model of the run cannot be checked`);
  return reader(lines, context);
}

// Début de session (B2 de la revue de #250) : le journal montre-t-il une
// session ouverte, une réponse du modèle ? Une ligne qui n'est pas un objet
// JSON (« Not logged in », C2 de #234) n'en montre aucune.
export interface SessionStart {
  started: boolean;
  answered: boolean;
}

type StartReader = (lines: readonly Line[], context: SessionContext) => SessionStart;

const START_READERS: ReadonlyMap<string, StartReader> = new Map<string, StartReader>([
  // Au relais (#256, B5) : la session se lit au journal de l'outil, la réponse
  // du modèle à la passerelle.
  ["claude-code", (lines, context) => relayStarted(lines.some((line) => line["type"] === "system" && line["subtype"] === "init"), context)],
  ["antigravity-cli", (lines, context) => relayStarted(lines.some((line) => line["event"] === "init"), context)],
  // Codex (#236, C1) : un fil ouvert ; en local, une requête que la passerelle
  // a vue servie ; sinon un message de l'agent ou un tour terminé.
  [
    "codex-cli",
    (lines, context) => relayed("codex-cli", context.access) ? relayStarted(lines.some((line) => line["type"] === "thread.started"), context) : ({
      started: lines.some((line) => line["type"] === "thread.started"),
      answered: context.access === "local" ? served(gatewayLines(context.gateway ?? "")).length > 0 : lines.some((line) => line["type"] === "turn.completed" || (line["type"] === "item.completed" && object(line["item"])?.["type"] === "agent_message")),
    }),
  ],
]);

export function sessionStart(tool: string, journal: string, context: SessionContext = {}): SessionStart {
  const reader = START_READERS.get(tool);
  if (reader === undefined) throw new ScoreError(`Tool ${tool} has no session reader: a failure before its agent cannot be checked`);
  // Ligne à ligne : une ligne illisible ne cache pas les autres.
  return reader(journal.split("\n").flatMap((line) => jsonLines(line) ?? []), context);
}

export function substitution(declared: DeclaredModels, session: SessionModels): Substitution {
  const models = [...session.main.filter((model) => model !== declared.model), ...session.annex.filter((model) => model !== declared.model && !declared.annexModels.includes(model))];
  // `default` : le niveau du modèle, que rien ne demande ni ne juge (#236).
  const effortChecked = session.effort !== undefined && declared.effort !== "default";
  const effortDiffers = effortChecked && session.effort !== declared.effort;
  return { substituted: models.length > 0 || effortDiffers, models: [...new Set(models)], effortChecked, ...(effortDiffers ? { effort: session.effort as string } : {}) };
}

function add(list: string[], model: unknown): void {
  if (typeof model === "string" && !list.includes(model)) list.push(model);
}

function relayStarted(started: boolean, { gateway }: SessionContext): SessionStart {
  return { started, answered: gateway !== undefined && relayStart(gateway).answered };
}

function relayedModels(names: readonly string[], { gateway, model, apiModel, annexModels = [], servedModels }: SessionContext): SessionModels {
  if (gateway === undefined) throw new ScoreError("A run behind the relay has no log of the bench gateway: its model cannot be checked");
  const session = gatewaySession(gateway, { model: model ?? apiModel ?? "", ...(apiModel === undefined ? {} : { apiModel }), annexModels, ...(servedModels === undefined ? {} : { servedModels }) });
  return { ...session, witness: witness(names, session) };
}

// Ligne à ligne : le témoin n'a pas à être lisible en entier (B4).
const readableLines = (journal: string): Line[] => journal.split("\n").flatMap((line) => jsonLines(line) ?? []);

// Claude Code, flux `stream-json`, relevé sur le journal du candidat d'essai
// (2.1.332) : `system/init.model`, `message.model` de chaque ligne
// `assistant`, `modelUsage` des lignes `result`.
function claudeCodeNames(journal: string): string[] {
  const names: string[] = [];
  for (const line of readableLines(journal)) {
    if (line["type"] === "system" && line["subtype"] === "init") add(names, line["model"]);
    if (line["type"] === "assistant") add(names, object(line["message"])?.["model"]);
    if (line["type"] === "result") for (const model of Object.keys(object(line["modelUsage"]) ?? {})) add(names, model);
  }
  return names;
}

// Codex : le flux `--json` ne nomme aucun modèle ; son fichier de session, si.
function codexNames(_journal: string, { rollout = "" }: SessionContext): string[] {
  const names: string[] = [];
  for (const line of readableLines(rollout)) if (line["type"] === "turn_context") add(names, object(line["payload"])?.["model"]);
  return names;
}

// Antigravity CLI : l'événement `init` du flux, qui répète le modèle demandé,
// et les lignes « Resolving model » du journal de l'outil (sonde de #235).
function antigravityNames(journal: string, { toolLog = "" }: SessionContext): string[] {
  const names: string[] = [];
  for (const line of readableLines(journal)) if (line["event"] === "init") add(names, object(line["init"])?.["model"]);
  for (const found of toolLog.matchAll(/Resolving model ([A-Za-z0-9._-]+)/g)) add(names, found[1]);
  return names;
}

function object(value: unknown): Line | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Line) : undefined;
}

function gatewayLines(gateway: string): Line[] {
  const lines = jsonLines(gateway);
  if (lines === undefined) throw new ScoreError("The log of the bench gateway is not readable: the model of the run cannot be checked");
  return lines;
}

// Les requêtes au modèle que la passerelle a vues servies en entier.
export function served(lines: readonly Line[]): Line[] {
  return lines.filter((line) => line["kind"] === "request" && line["path"] === "/v1/responses" && line["allowed"] === true && line["completed"] === true);
}

// Codex CLI (#236, B1, E2). Le flux `--json` ne nomme ni le modèle ni
// l'effort (0.174.0, `exec_events.rs`). En local, ils se lisent dans le
// journal de la passerelle, que l'agent n'atteint pas ; sinon dans le fichier
// de session de Codex, écrit dans le conteneur (`turn_context`).
function codex(_journal: readonly Line[], context: SessionContext): SessionModels {
  return context.access === "local" ? codexLocal(context) : codexSession(context);
}

function codexLocal({ gateway, annexModels = [] }: SessionContext): SessionModels {
  if (gateway === undefined) throw new ScoreError("A local run of Codex has no log of the bench gateway: its model cannot be checked");
  const requests = served(gatewayLines(gateway));
  if (requests.length === 0) throw new ScoreError("The log of the bench gateway shows no request of the model served: the model of the run cannot be checked");
  const main: string[] = [];
  const annex: string[] = [];
  const efforts: string[] = [];
  let total = 0;
  let other = 0;
  let readable = true;
  for (const request of requests) {
    const model = request["model"] as string;
    const isAnnex = annexModels.includes(model);
    add(isAnnex ? annex : main, model);
    // Le modèle que le serveur nomme, s'il diffère de celui demandé.
    if (typeof request["served"] === "string" && request["served"] !== model) add(main, request["served"]);
    if (!isAnnex) add(efforts, request["effort"]);
    const tokens = object(request["usage"])?.["output_tokens"];
    if (typeof tokens === "number") {
      total += tokens;
      if (isAnnex) other += tokens;
    } else readable = false;
  }
  if (main.length === 0) throw new ScoreError("The log of the bench gateway shows no request of the model served, only annex ones: the model of the run cannot be checked");
  const duration = requests.reduce((sum, request) => sum + (typeof request["durationMs"] === "number" ? (request["durationMs"] as number) : 0), 0);
  return { main, annex, ...(efforts.length === 1 ? { effort: efforts[0] as string } : {}), ...(readable ? { outputTokens: { total, annex: other } } : {}), modelApiMs: duration };
}

function codexSession({ rollout, annexModels = [] }: SessionContext): SessionModels {
  if (rollout === undefined) throw new ScoreError("A remote run of Codex has no session file: its model cannot be checked");
  const lines = jsonLines(rollout);
  if (lines === undefined) throw new ScoreError("The session file of Codex is not readable: the model of the run cannot be checked");
  const turns = lines.flatMap((line) => (line["type"] === "turn_context" ? [object(line["payload"]) ?? {}] : []));
  if (turns.length === 0) throw new ScoreError("The session file of Codex has no turn: the model of the run cannot be checked");
  const main: string[] = [];
  const annex: string[] = [];
  const efforts: string[] = [];
  for (const turn of turns) {
    const model = turn["model"];
    add(typeof model === "string" && annexModels.includes(model) ? annex : main, model);
    add(efforts, turn["effort"]);
  }
  return { main, annex, ...(efforts.length === 1 ? { effort: efforts[0] as string } : {}) };
}
