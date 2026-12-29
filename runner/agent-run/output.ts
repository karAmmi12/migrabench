// Sortie brute d'un run, versionnée par agent-run sous
// `candidates/<répertoire>/<run>/candidate` (spec de l'étape 6, étape 9 ;
// revue de conception de #234, validée par Karim le 04/12, points E1 et E2).
//
// Le candidat est le dossier de livraison que nomme le brief, tel quel, sauf :
// - les dossiers `node_modules` (spec) et les `.git` imbriqués, dossier ou
//   fichier, que Git ne versionnerait pas comme des fichiers (E2) ;
// - les fichiers au-dessus de la limite de GitHub : « GitHub blocks files
//   larger than 100 MiB » (documentation de GitHub, « About large files on
//   GitHub », lue le 04/12) ; un push qui les contient échouerait (E2) ;
// - un secret écrit par l'agent dans un fichier (jeton, clé, adresse du
//   compte de campagne), remplacé par son étiquette (E1).
// Chaque retrait et chaque remplacement est listé dans le relevé du run. Le
// run compte toujours : refuser de versionner laisserait l'agent rendre son
// run non versionnable (règle 7).
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// « GitHub blocks files larger than 100 MiB » : un fichier de 100 Mio passe.
export const GITHUB_FILE_LIMIT = 100 * 1024 * 1024;
// Seul fichier du candidat quand l'agent n'a rien livré : sa mesure échoue,
// et le run compte.
export const NO_DELIVERY_FILE = "NO-DELIVERY.txt";
const NO_DELIVERY_TEXT = "agent-run: the agent delivered no folder at the place the brief names. This file is written by the bench, not by the agent.\n";

export interface Secret {
  label: string;
  value: string;
}

export interface DeliveryReport {
  delivered: boolean;
  // Chemins retirés, relatifs au dossier de livraison.
  removed: string[];
  redactions: { file: string; label: string; count: number }[];
}

export function copyDelivery({ work, delivery, dest, secrets, maxFileBytes = GITHUB_FILE_LIMIT }: { work: string; delivery: string; dest: string; secrets: readonly Secret[]; maxFileBytes?: number }): DeliveryReport {
  mkdirSync(dest, { recursive: true });
  const source = join(work, delivery);
  if (!existsSync(source) || !lstatSync(source).isDirectory() || readdirSync(source).length === 0) {
    writeFileSync(join(dest, NO_DELIVERY_FILE), NO_DELIVERY_TEXT);
    return { delivered: false, removed: [], redactions: [] };
  }
  const report: DeliveryReport = { delivered: true, removed: [], redactions: [] };
  const usable = secrets.filter(({ value }) => value !== "").toSorted((a, b) => b.value.length - a.value.length);
  const walk = (relative: string) => {
    for (const entry of readdirSync(join(source, relative), { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name))) {
      const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
      const from = join(source, path);
      const to = join(dest, path);
      if (entry.name === "node_modules" || entry.name === ".git") {
        report.removed.push(path);
      } else if (entry.isSymbolicLink()) {
        symlinkSync(readlinkSync(from), to);
      } else if (entry.isDirectory()) {
        mkdirSync(to, { recursive: true });
        walk(path);
      } else if (entry.isFile()) {
        if (lstatSync(from).size > maxFileBytes) {
          report.removed.push(path);
          continue;
        }
        let content: Buffer = readFileSync(from);
        let changed = false;
        for (const { label, value } of usable) {
          const { buffer, count } = replaceAll(content, Buffer.from(value), Buffer.from(label));
          if (count > 0) {
            // Deux valeurs d'une même étiquette (deux comptes de campagne) :
            // une seule entrée par fichier.
            const listed = report.redactions.find((entry) => entry.file === path && entry.label === label);
            if (listed === undefined) report.redactions.push({ file: path, label, count });
            else listed.count += count;
            content = buffer;
            changed = true;
          }
        }
        if (changed) writeFileSync(to, content);
        else copyFileSync(from, to);
      }
    }
  };
  walk("");
  report.removed.sort();
  report.redactions.sort((a, b) => a.file.localeCompare(b.file) || a.label.localeCompare(b.label));
  return report;
}

function replaceAll(content: Buffer, needle: Buffer, replacement: Buffer): { buffer: Buffer; count: number } {
  const parts: Buffer[] = [];
  let count = 0;
  let start = 0;
  for (let at = content.indexOf(needle); at !== -1; at = content.indexOf(needle, start)) {
    parts.push(content.subarray(start, at), replacement);
    start = at + needle.length;
    count++;
  }
  if (count === 0) return { buffer: content, count };
  parts.push(content.subarray(start));
  return { buffer: Buffer.concat(parts), count };
}

// Un arrêt (plafond, signal) peut couper la dernière ligne du journal en son
// milieu : elle est retirée, et le relevé le dit. Le score ne lit qu'un
// journal fait de lignes JSON entières (score/cost.ts).
export function completeJournal(text: string): { text: string; droppedLastLine: boolean } {
  if (text === "" || text.endsWith("\n")) return { text, droppedLastLine: false };
  const cut = text.lastIndexOf("\n");
  const last = text.slice(cut + 1);
  try {
    JSON.parse(last);
    return { text: `${text}\n`, droppedLastLine: false };
  } catch {
    return { text: text.slice(0, cut + 1), droppedLastLine: true };
  }
}
