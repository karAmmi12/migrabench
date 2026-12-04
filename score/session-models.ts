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
// Fonctions pures, sur un journal déjà lu.
import { jsonLines, type Line } from "./cost.ts";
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
}

// Ce qu'un lecteur lit à côté du journal de l'outil (#236) : le mode d'accès
// et les modèles annexes déclarés, le journal de la passerelle du banc, écrit
// hors de portée de l'agent, et le fichier de session de l'outil.
export interface SessionContext {
  access?: "subscription" | "api-key" | "local";
  annexModels?: readonly string[];
  gateway?: string;
  rollout?: string;
  // Journal de l'outil, écrit sur sa sortie d'erreur (#235).
  toolLog?: string;
}

export const GATEWAY_FILE = "gateway.jsonl";
export const ROLLOUT_FILE = "rollout.jsonl";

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

const READERS: ReadonlyMap<string, ModelReader> = new Map<string, ModelReader>([["claude-code", claudeCode], ["codex-cli", codex]]);

export function sessionModels(tool: string, journal: string, context: SessionContext = {}): SessionModels {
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
  ["claude-code", (lines) => ({ started: lines.some((line) => line["type"] === "system" && line["subtype"] === "init"), answered: lines.some((line) => line["type"] === "assistant") })],
  // Codex (#236, C1) : un fil ouvert ; en local, une requête que la passerelle
  // a vue servie ; sinon un message de l'agent ou un tour terminé.
  [
    "codex-cli",
    (lines, context) => ({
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

// Claude Code, flux `stream-json`, relevé sur le journal du candidat d'essai
// (2.1.332) : `system/init.model` ; `message.model` de chaque ligne
// `assistant`, dont `parent_tool_use_id` est nul sur le fil principal ;
// `modelUsage` de la dernière ligne `result` (cumulée, sous-agents compris,
// score/cost.ts). Aucun champ ne porte le niveau d'effort.
function claudeCode(lines: readonly Line[]): SessionModels {
  const init = lines.find((line) => line["type"] === "system" && line["subtype"] === "init");
  if (init === undefined || typeof init["model"] !== "string") throw new ScoreError("The Claude Code journal has no init line with a model: the model of the run cannot be checked");
  const main: string[] = [init["model"]];
  const annex: string[] = [];
  for (const line of lines) {
    if (line["type"] !== "assistant") continue;
    const message = line["message"];
    const model = typeof message === "object" && message !== null ? (message as Line)["model"] : undefined;
    const parent = line["parent_tool_use_id"];
    add(parent === null || parent === undefined ? main : annex, model);
  }
  const result = lines.filter((line) => line["type"] === "result").at(-1);
  const usage = result?.["modelUsage"];
  const byModel = typeof usage === "object" && usage !== null ? Object.entries(usage as Record<string, unknown>) : [];
  for (const [model] of byModel) if (!main.includes(model)) add(annex, model);
  const counted = byModel.map(([model, entry]) => [model, typeof entry === "object" && entry !== null ? (entry as Line)["outputTokens"] : undefined] as const);
  const readable = counted.length > 0 && counted.every(([, tokens]) => typeof tokens === "number");
  const outputTokens = readable
    ? {
        total: counted.reduce((sum, [, tokens]) => sum + (tokens as number), 0),
        annex: counted.filter(([model]) => annex.includes(model)).reduce((sum, [, tokens]) => sum + (tokens as number), 0),
      }
    : undefined;
  return { main, annex: annex.filter((model) => !main.includes(model)), ...(outputTokens === undefined ? {} : { outputTokens }) };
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
