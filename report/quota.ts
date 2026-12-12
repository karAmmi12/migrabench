// Attente après un refus pour quota (G8 de #237 ; revue de conception de #240,
// points 2 à 4, validée par Karim le 07/12), lue au journal de la passerelle :
// du début du premier 429 d'une série au début de la requête servie suivante.
// Une borne haute : l'outil peut travailler en local pendant ce temps. Un
// refus que rien ne suit reste hors du total. Une réponse 503 (modèle
// surchargé) n'est pas un refus pour quota : comptée à part, elle n'ouvre ni ne
// ferme une attente (#240). Une durée d'information, jamais
// un critère : elle n'entre dans aucun verdict.
//
// Fonction pure, sur un journal déjà lu.
import { jsonLines } from "../score/cost.ts";
import { generates } from "../score/model-routes.ts";

export type QuotaWaits = { read: false } | { read: true; refusals: number; waits: number; waitedMs: number; unresumed: number; unavailable: number };

export function quotaWaits(gateway: string | undefined): QuotaWaits {
  const lines = gateway === undefined ? undefined : jsonLines(gateway);
  const requests = (lines ?? [])
    .filter((line) => line["kind"] === "request" && line["allowed"] === true && generates(line["path"]))
    .map((line) => ({ at: Date.parse(String(line["at"])), status: line["status"] }))
    .toSorted((a, b) => a.at - b.at);
  // Rien d'examiné, ou une heure illisible : non mesuré, jamais zéro.
  if (requests.length === 0 || requests.some(({ at }) => Number.isNaN(at))) return { read: false };
  const found = { read: true as const, refusals: 0, waits: 0, waitedMs: 0, unresumed: 0, unavailable: 0 };
  let since: number | undefined;
  for (const { at, status } of requests) {
    if (status === 429) {
      found.refusals += 1;
      found.unresumed += 1;
      since ??= at;
    } else if (status === 200 && since !== undefined) {
      found.waits += 1;
      found.waitedMs += at - since;
      found.unresumed = 0;
      since = undefined;
    } else if (status === 503) {
      found.unavailable += 1;
    }
  }
  return found;
}
