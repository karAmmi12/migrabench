// Journal de la passerelle pour les runs au relais (#256).
//
// COPIE DU VRAI JOURNAL de la sonde d'un tour, lancée par Karim le 04/12 avec
// le vrai jeton (fixtures/agent-probes/claude-code-relay/20261204T212504Z/
// gateway.jsonl, commit 0cc2fd8). Chaque variante en dérive et ne change que
// les champs que le test regarde ; la variante Gemini est CONSTRUITE
// d'après les sondes hors réseau (route de 1.5.24, commit 6e268ca,
// fixtures/agent-probes/gateway-relay-offline/).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../../shared/root.ts";

export const RELAY_LOG = readFileSync(join(ROOT, "fixtures/agent-probes/claude-code-relay/20261204T212504Z/gateway.jsonl"), "utf8");

type Entry = Record<string, unknown>;
const entries = (): Entry[] => RELAY_LOG.trim().split("\n").map((line) => JSON.parse(line) as Entry);
const jsonl = (list: readonly Entry[]) => list.map((entry) => `${JSON.stringify(entry)}\n`).join("");

// Le vrai journal, chaque requête changée par l'appelant.
export function relayWith(change: (request: Entry) => Entry): string {
  return jsonl(entries().map((entry) => (entry["kind"] === "request" ? change(entry) : entry)));
}

// Le fournisseur nomme un autre modèle que celui demandé : une substitution.
export const substitutedRelay = (served = "claude-haiku-5-5") => relayWith((request) => ({ ...request, served }));
// Aucune requête servie : le statut que rend le fournisseur.
export const unservedRelay = (status: number) => relayWith(({ served: _, usage: __, ...request }) => ({ ...request, status, completed: false }));
export const geminiRelay = (model = "gemini-4-hydrogen") => relayWith((request) => ({ ...request, path: `/v1beta/models/${model}:streamGenerateContent?alt=sse`, model, served: model, usage: { candidatesTokenCount: 5 } }));
