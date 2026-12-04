// Ce que le journal de la passerelle du banc dit d'un run dont le modèle est
// relayé (#256 ; revue de conception validée par Karim le 04/12). La
// passerelle est la source de vérité du modèle et de l'effort ; son journal
// est écrit hors de portée de l'agent, celui de l'outil n'est qu'un témoin.
//
// - B1 : le nom vu par l'API (`apiModel`) est comparé à l'égalité exacte, et
//   rapporté sous le nom déclaré à l'outil (`model`) ;
// - B2, C2 : une requête refusée est comptée, jamais une substitution ;
// - B3 : seule la réponse du fournisseur fait une substitution, quand elle
//   nomme un autre modèle que celui demandé, hors des noms servis déclarés ;
// - B4 : le journal de l'outil nomme des modèles que la passerelle n'a pas
//   servis : relevés, sans effet ;
// - B5, B6 : un modèle a répondu quand une requête a été servie ; une limite
//   d'usage avant toute réponse est un 429 du fournisseur ;
// - C3 : l'effort des requêtes du modèle déclaré qui le montrent.
//
// Fonctions pures, sur un journal déjà lu.
import { jsonLines, type Line } from "./cost.ts";
import { ScoreError } from "./input.ts";
import type { SessionModels } from "./session-models.ts";

export interface RelayDeclaration {
  model: string;
  // Nom du modèle dans l'API, quand l'outil le nomme autrement.
  apiModel?: string;
  annexModels: readonly string[];
  // Autres noms que le fournisseur peut donner dans sa réponse, relevés sur le
  // run de contrôle.
  servedModels?: readonly string[];
}

export interface GatewayCalls {
  served: number;
  // Requêtes servies du modèle déclaré qui ne montrent aucun effort.
  effortUnseen: number;
  refused: { model?: string; refusal: string; count: number }[];
  // La passerelle a cessé d'écrire les requêtes refusées à sa borne : le
  // compte est un minimum.
  refusedTruncated?: true;
}

export type RelaySession = SessionModels & { calls: GatewayCalls };

// Les routes qui font répondre le modèle : un décompte de jetons n'en est pas.
const GENERATES = /^\/v1\/(messages|responses)(\?|$)|:(streamGenerateContent|generateContent)(\?|$)/;

function requests(gateway: string): Line[] {
  const lines = jsonLines(gateway);
  if (lines === undefined) throw new ScoreError("The log of the bench gateway is not readable: the model of the run cannot be checked");
  return lines.filter((line) => line["kind"] === "request");
}

const generating = (lines: readonly Line[]) => lines.filter((line) => line["allowed"] === true && typeof line["path"] === "string" && GENERATES.test(line["path"]));
const answered = (line: Line) => line["status"] === 200 && line["completed"] === true;
const record = (value: unknown): Line => (typeof value === "object" && value !== null ? (value as Line) : {});
const number = (value: unknown) => (typeof value === "number" ? value : undefined);

// Jetons de sortie : `output_tokens` chez Anthropic ; chez Gemini les jetons
// des candidats et ceux de réflexion (à confirmer au run de contrôle).
function outputOf(usage: unknown): number | undefined {
  const found = record(usage);
  const direct = number(found["output_tokens"]);
  if (direct !== undefined) return direct;
  const candidates = number(found["candidatesTokenCount"]);
  return candidates === undefined ? undefined : candidates + (number(found["thoughtsTokenCount"]) ?? 0);
}

function add<T>(list: T[], value: T): void {
  if (!list.includes(value)) list.push(value);
}

export function gatewaySession(gateway: string, { model, apiModel = model, annexModels, servedModels = [] }: RelayDeclaration): RelaySession {
  const all = requests(gateway);
  const allowed = generating(all);
  const served = allowed.filter(answered);
  if (served.length === 0) throw new ScoreError("The log of the bench gateway shows no request of the model served: the model of the run cannot be checked");
  const declared = (name: string) => (name === apiModel ? model : name);
  const main: string[] = [];
  const annex: string[] = [];
  const efforts: string[] = [];
  let effortUnseen = 0;
  let total = 0;
  let other = 0;
  let readable = true;
  for (const request of served) {
    const asked = request["model"] as string;
    const isAnnex = annexModels.includes(asked);
    add(isAnnex ? annex : main, declared(asked));
    if (!isAnnex) {
      if (typeof request["effort"] === "string") add(efforts, request["effort"]);
      else effortUnseen += 1;
    }
    const tokens = outputOf(request["usage"]);
    if (tokens === undefined) readable = false;
    else {
      total += tokens;
      if (isAnnex) other += tokens;
    }
  }
  if (main.length === 0) throw new ScoreError("The log of the bench gateway shows no request of the model served, only annex ones: the model of the run cannot be checked");
  // B3 : la réponse du fournisseur, entière ou non.
  for (const request of allowed) {
    const answer = request["served"];
    if (typeof answer === "string" && answer !== request["model"] && !servedModels.includes(answer)) add(main, answer);
  }
  const refused: GatewayCalls["refused"] = [];
  for (const request of all.filter((line) => line["allowed"] === false)) {
    const refusal = String(request["refusal"]);
    const name = typeof request["model"] === "string" ? request["model"] : undefined;
    const same = refused.find((entry) => entry.model === name && entry.refusal === refusal);
    if (same === undefined) refused.push({ ...(name === undefined ? {} : { model: name }), refusal, count: 1 });
    else same.count += 1;
  }
  const truncated = (jsonLines(gateway) ?? []).some((line) => line["kind"] === "truncated" && line["of"] === "request");
  const modelApiMs = served.reduce((sum, request) => sum + (number(request["durationMs"]) ?? 0), 0);
  return { main, annex, ...(efforts.length === 1 ? { effort: efforts[0] as string } : {}), ...(readable ? { outputTokens: { total, annex: other } } : {}), modelApiMs, calls: { served: served.length, effortUnseen, refused, ...(truncated ? { refusedTruncated: true as const } : {}) } };
}

export function relayStart(gateway: string): { answered: boolean; usageLimited: boolean } {
  const allowed = generating(requests(gateway));
  const found = allowed.some(answered);
  return { answered: found, usageLimited: !found && allowed.some((line) => line["status"] === 429) };
}

export function witness(journalModels: readonly string[], session: SessionModels): string[] {
  const served = [...session.main, ...session.annex];
  return [...new Set(journalModels.filter((model) => !served.includes(model)))];
}
