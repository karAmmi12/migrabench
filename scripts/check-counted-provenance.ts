// Job « Provenance des mesures comptées » (#97) : pour chaque dossier de
// results/counted/ que la PR ajoute ou modifie, vérifie par l'API GitHub que
// l'exécution de CI citée existe, porte sur le commit du banc de la mesure et
// a un job `measures` réussi (scripts/counted-provenance.ts). Une PR qui n'en
// touche aucun ne fait aucune requête. API injoignable ou dépôt inconnu : le
// contrôle échoue, jamais de mesure validée sans vérification.
// Variables : BASE_SHA et HEAD_SHA (la PR), GITHUB_REPOSITORY, GH_TOKEN.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../shared/root.ts";
import { checkCountedProvenance, COUNTED_DIR, countedDirectoriesIn, ghApi, ProvenanceUnavailable } from "./counted-provenance.ts";

// Caractères qu'une commande de workflow GitHub encode dans un message.
function escapeAnnotation(message: string): string {
  return message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

const { BASE_SHA, HEAD_SHA, GITHUB_REPOSITORY } = process.env;
if (BASE_SHA === undefined || HEAD_SHA === undefined) {
  console.log("::error::BASE_SHA et HEAD_SHA sont requis : le contrôle porte sur les mesures qu'une PR ajoute ou modifie.");
  process.exit(1);
}

// Ajoutés ou modifiés (A, M), sans détection de renommage : un dossier déplacé
// compte comme ajouté.
const files = execFileSync("git", ["diff", "--name-only", "--no-renames", "--diff-filter=AM", `${BASE_SHA}...${HEAD_SHA}`, "--", `${COUNTED_DIR}/`], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter((line) => line !== "");
const directories = countedDirectoriesIn(files);

try {
  const problems = await checkCountedProvenance({
    directories,
    readMeasure: (directory) => {
      const file = join(ROOT, COUNTED_DIR, directory, "measure.json");
      return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
    },
    api: ghApi,
    repository: GITHUB_REPOSITORY,
  });
  for (const problem of problems) console.log(`::error::${escapeAnnotation(problem)}`);
  if (problems.length > 0) process.exitCode = 1;
  else console.log(directories.length === 0 ? "La PR n'ajoute ni ne modifie aucune mesure comptée : rien à vérifier." : `Provenance vérifiée pour ${directories.length} mesure(s) comptée(s) : ${directories.join(", ")}.`);
} catch (error) {
  if (!(error instanceof ProvenanceUnavailable)) throw error;
  console.log(`::error::${escapeAnnotation(`Provenance non évaluable, le contrôle échoue : ${error.message}`)}`);
  process.exitCode = 1;
}
