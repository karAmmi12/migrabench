// Faits Git du gel des critères (score/freeze.ts ; revue de conception de
// #233, point G2). Il faut l'historique complet : en CI, `fetch-depth: 0`.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cited, sha256 } from "../shared/digest.ts";
import { type FreezeHistory } from "./freeze.ts";
import { git, gitOut, isAncestor } from "./git.ts";
import { ScoreError } from "./input.ts";

// Le sha256 de chaque fichier du dossier d'une mesure versionnée, chemin
// relatif au dossier ; absent si le dossier n'existe pas (revue de conception
// de #310, points 3 à 5). Jamais à travers un lien symbolique.
export function measureFileDigests(root: string, path: string): Record<string, string> | undefined {
  const top = lstatSync(join(root, path), { throwIfNoEntry: false });
  if (top === undefined) return undefined;
  if (!top.isDirectory()) throw new ScoreError(`${path} is not a folder`);
  const found: Record<string, string> = {};
  const visit = (relative: string) => {
    for (const entry of readdirSync(join(root, path, relative), { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name))) {
      const name = relative === "" ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) visit(name);
      else if (entry.isFile()) found[name] = cited(sha256(readFileSync(join(root, path, name))));
      else throw new ScoreError(`${path}/${name} is not a regular file`);
    }
  };
  visit("");
  return found;
}

export function freezeHistory(root: string): FreezeHistory {
  return {
    isAncestor: (ancestor, descendant) => isAncestor(root, ancestor, descendant),
    changes: (from, to, paths) => {
      // La lignée principale seule, chaque commit comparé à son premier
      // parent : une fusion porte ce qu'elle apporte à `main` (revue de #233),
      // un commit écrasé porte sa PR. Un commit par bloc, « @<hash> » puis ses
      // fichiers. Sans détection des déplacements : un fichier déplacé hors
      // d'un chemin gelé y change.
      const stdout = gitOut(root, ["log", "--first-parent", "-m", "--no-renames", "--format=@%H", "--name-only", `${from}..${to}`, "--", ...paths]);
      const found: { commit: string; files: string[] }[] = [];
      for (const line of stdout.split("\n")) {
        if (line.startsWith("@")) found.push({ commit: line.slice(1), files: [] });
        else if (line !== "") found.at(-1)?.files.push(line);
      }
      return found.filter(({ files }) => files.length > 0).reverse();
    },
  };
}

// Un fichier gelé par G2 (le kit de la campagne, la liste des mesures
// exemptées) : lu au commit de G2, et le même à HEAD et dans l'arbre de
// travail (relecture Gemini de #333, bloquant 1).
export function frozenFile(root: string, second: string, path: string): string {
  const at = (revision: string) => {
    const result = git(root, ["show", `${revision}:${path}`]);
    return result.status === 0 ? result.stdout : undefined;
  };
  const frozen = at(second);
  if (frozen === undefined) throw new ScoreError(`${path} is not in the second freeze ${second}`);
  const tree = lstatSync(join(root, path), { throwIfNoEntry: false });
  const current = tree?.isFile() === true ? readFileSync(join(root, path), "utf8") : undefined;
  if (at("HEAD") !== frozen || current !== frozen) throw new ScoreError(`${path} differs from its version at the second freeze ${second}`);
  return frozen;
}
