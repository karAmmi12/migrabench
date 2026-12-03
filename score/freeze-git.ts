// Faits Git du gel des critères (score/freeze.ts ; revue de conception de
// #233, point G2). Il faut l'historique complet : en CI, `fetch-depth: 0`.
import { type FreezeHistory } from "./freeze.ts";
import { gitOut, isAncestor } from "./git.ts";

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
