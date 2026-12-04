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
}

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

type ModelReader = (lines: readonly Line[]) => SessionModels;

const READERS: ReadonlyMap<string, ModelReader> = new Map([["claude-code", claudeCode]]);

export function sessionModels(tool: string, journal: string): SessionModels {
  const reader = READERS.get(tool);
  if (reader === undefined) throw new ScoreError(`Tool ${tool} has no model reader: the model of its runs cannot be checked`);
  const lines = jsonLines(journal);
  if (lines === undefined) throw new ScoreError(`The journal of ${tool} is not readable: the model of the run cannot be checked`);
  return reader(lines);
}

// Début de session (B2 de la revue de #250) : le journal montre-t-il une
// session ouverte, une réponse du modèle ? Une ligne qui n'est pas un objet
// JSON (« Not logged in », C2 de #234) n'en montre aucune.
export interface SessionStart {
  started: boolean;
  answered: boolean;
}

const START_READERS: ReadonlyMap<string, (lines: readonly Line[]) => SessionStart> = new Map([
  ["claude-code", (lines) => ({ started: lines.some((line) => line["type"] === "system" && line["subtype"] === "init"), answered: lines.some((line) => line["type"] === "assistant") })],
]);

export function sessionStart(tool: string, journal: string): SessionStart {
  const reader = START_READERS.get(tool);
  if (reader === undefined) throw new ScoreError(`Tool ${tool} has no session reader: a failure before its agent cannot be checked`);
  // Ligne à ligne : une ligne illisible ne cache pas les autres.
  return reader(journal.split("\n").flatMap((line) => jsonLines(line) ?? []));
}

export function substitution(declared: DeclaredModels, session: SessionModels): Substitution {
  const models = [...session.main.filter((model) => model !== declared.model), ...session.annex.filter((model) => model !== declared.model && !declared.annexModels.includes(model))];
  const effortChecked = session.effort !== undefined;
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
