// Les fichiers de session copiés d'un conteneur d'agent (#236, revue de spec) :
// l'agent les écrit, `docker cp` en garde les liens. Le banc ne lit que des
// fichiers ordinaires nommés `.jsonl`, sans suivre aucun lien, et jusqu'à une
// taille bornée.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const SESSION_BYTES = 64 * 1024 * 1024;

export function readSessionFiles(root: string, limit = SESSION_BYTES): string | undefined {
  let left = limit;
  const read: string[] = [];
  const walk = (path: string) => {
    const found = lstatSync(path);
    if (found.isDirectory()) for (const name of readdirSync(path).toSorted()) walk(join(path, name));
    else if (found.isFile() && path.endsWith(".jsonl") && found.size <= left) {
      left -= found.size;
      read.push(readFileSync(path, "utf8"));
    }
  };
  walk(root);
  return read.length === 0 ? undefined : read.join("");
}
