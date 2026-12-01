// Poids du bundle (spec de l'étape 4, « Poids du bundle (relevé) ») : les
// ressources JS que les pages du candidat ont chargées pendant l'oracle, lues
// dans les HAR de ses scénarios. Chaque ressource est comptée une fois, par
// l'empreinte de son contenu décodé : le même bundle chargé par 38 scénarios,
// ou servi sous deux URL, compte une fois.
//
// Un résultat relevé, `js-resources` (décision de Karim du 01/12) :
// - `examined` : les HAR lus, comme `tables-count`. Le candidat de référence,
//   qui relaie le legacy, charge 0 octet de JS : il est `measured` à 0 octet,
//   la valeur de référence. `not-evaluable` seulement sans HAR, ou dès qu'un
//   corps JS n'a pas pu être lu : un poids partiel serait trompeur ;
// - `values` :
//   - `hars` : les HAR lus ;
//   - `jsEntries` : les entrées JS, doublons compris ;
//   - `transferredBytes` : la somme des octets transférés de chaque ressource,
//     lus dans `response.bodySize` : le corps tel qu'il passe sur le fil,
//     compressé et découpé (sonde de #130 : `/gzip-text`, `bodySize` 66 pour
//     35 octets décodés). Pour une ressource vue plusieurs fois, le plus grand ;
//   - `decompressedBytes` : la somme des octets décodés, lus dans
//     `response.content.size`, ou la longueur du corps décodé quand il vaut
//     la sentinelle -1 ;
//   - `unreadBodies` : les entrées JS dont le HAR n'a pas gardé le corps,
//     sans empreinte possible, donc hors du compte ;
// - `findings` : une ligne par ressource (première URL, empreinte, tailles,
//   entrées), puis une par corps non lu ;
// - `raw` : chaque HAR, par son chemin sous le dossier des bruts.
//
// Une ressource est JS par le type de média de sa réponse (premier
// `Content-Type`, avant le `;`), quelle que soit son URL ou son origine : c'est
// ce que le navigateur accepte d'exécuter comme module. Les réponses sans
// corps à peser sont écartées, ni ressource ni corps non lu, comme par la
// valeur témoin (gates/witness-value.ts) : sans réponse (`status: -1`), `304`,
// requête `HEAD`, corps vide (`bodySize: 0`).
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, dirname, relative } from "node:path";
import { citedFileSha256 } from "../shared/digest.ts";
import type { Gate } from "./registry.ts";
import { measured } from "./result.ts";
import type { Har } from "./witness-value.ts";

const GATE = "bundle-weight";
// Délai de conception : la lecture des HAR d'une exécution de l'oracle.
const BUNDLE_WEIGHT_TIMEOUT_MS = 60_000;

// Types de média JavaScript (RFC 9239), en minuscules.
const JS_MEDIA = new Set(["text/javascript", "application/javascript", "application/x-javascript", "application/ecmascript", "text/ecmascript"]);

export interface BundleResource {
  url: string;
  sha256: string;
  transferredBytes: number;
  decompressedBytes: number;
  // Entrées des HAR qui portent ce contenu.
  entries: number;
}

export interface UnreadScript {
  scenario: string;
  url: string;
  unread: true;
}

export interface BundleWeight {
  examined: number;
  // Faux dès qu'un corps JS n'a pas pu être lu.
  evaluable: boolean;
  findings: (BundleResource | UnreadScript)[];
  values: { hars: number; jsEntries: number; transferredBytes: number; decompressedBytes: number; unreadBodies: number };
}

export function weighBundle(hars: readonly { scenario: string; har: Har }[]): BundleWeight {
  const resources = new Map<string, BundleResource>();
  const unread: UnreadScript[] = [];
  let jsEntries = 0;
  for (const { scenario, har } of hars) {
    for (const { request, response } of har.log.entries) {
      const type = response.headers.find(({ name }) => name.toLowerCase() === "content-type");
      if (!JS_MEDIA.has((type?.value.split(";")[0] ?? "").trim().toLowerCase())) continue;
      if (response.status === -1 || response.status === 304 || request.method.toUpperCase() === "HEAD" || response.bodySize === 0) continue;
      jsEntries++;
      const { text, encoding, size } = response.content;
      if (text === undefined) {
        unread.push({ scenario, url: request.url, unread: true });
        continue;
      }
      const body = encoding === "base64" ? Buffer.from(text, "base64") : Buffer.from(text, "utf8");
      const sha256 = `sha256:${createHash("sha256").update(body).digest("hex")}`;
      const transferred = Math.max(response.bodySize ?? 0, 0);
      const known = resources.get(sha256);
      if (known === undefined) {
        resources.set(sha256, { url: request.url, sha256, transferredBytes: transferred, decompressedBytes: size === undefined || size < 0 ? body.length : size, entries: 1 });
      } else {
        known.entries++;
        known.transferredBytes = Math.max(known.transferredBytes, transferred);
      }
    }
  }
  const kept = [...resources.values()];
  const sum = (pick: (resource: BundleResource) => number) => kept.reduce((total, resource) => total + pick(resource), 0);
  return {
    examined: hars.length,
    evaluable: unread.length === 0,
    findings: [...kept, ...unread],
    values: { hars: hars.length, jsEntries, transferredBytes: sum(({ transferredBytes }) => transferredBytes), decompressedBytes: sum(({ decompressedBytes }) => decompressedBytes), unreadBodies: unread.length },
  };
}

export const bundleWeightGate: Gate = {
  name: GATE,
  group: "files",
  results: { "js-resources": "measured" },
  timeoutMs: BUNDLE_WEIGHT_TIMEOUT_MS,
  examine: async ({ rawDir, oracle }) => {
    const hars = await Promise.all(oracle.harFiles.map(async (file) => ({ file, scenario: basename(dirname(file)), har: JSON.parse(await readFile(file, "utf8")) as Har })));
    const { examined, evaluable, findings, values } = weighBundle(hars);
    const raw = Object.fromEntries(await Promise.all(hars.map(async ({ file }) => [relative(rawDir, file), await citedFileSha256(file)])));
    return [measured({ gate: GATE, name: "js-resources", examined, evaluable, findings, values, raw })];
  },
};
