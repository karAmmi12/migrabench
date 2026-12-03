// Identifiant de la mesure (spec de l'étape 3, « Contenu de measure.json ») :
// <horodatage>-<commit court>-<nom du candidat>, le nom étant le chemin du
// candidat sous candidates/ ou fixtures/, barres remplacées par des tirets. En
// CI, il se termine par l'exécution, la tentative et le rang
// (`-ci<identifiant>.<tentative>-<rang>`) : deux runners qui démarrent dans la
// même seconde, au même commit, sur le même candidat, ne se donnent plus le
// même nom (#217). Il nomme le dossier de la mesure et celui de ses bruts.
import { posix } from "node:path";
import { type CiRun, ciRunOf, timestamp } from "../oracle/ci-run.ts";

const CANDIDATE_ROOTS = ["candidates", "fixtures"] as const;

export function measureId(startedAt: Date, benchCommit: string, candidate: string, env: Readonly<Record<string, string | undefined>> = process.env): string {
  const ciRun = ciRunOf(env);
  return `${timestamp(startedAt)}-${benchCommit.slice(0, 7)}-${candidateName(candidate)}${ciRun === undefined ? "" : ciRunSuffix(ciRun)}`;
}

// Fin de l'identifiant d'une mesure faite en CI, la même que celle du nom d'un
// résultat d'oracle ou d'étalonnage (oracle/ci-run.ts, `resultFileName`).
export function ciRunSuffix({ runId, attempt, rank }: CiRun): string {
  return `-ci${runId}.${attempt}-${rank}`;
}

// Nom du candidat dans l'identifiant ; refuse un dossier hors de candidates/ et fixtures/.
export function candidateName(candidate: string): string {
  const [root, ...rest] = posix.normalize(candidate).replace(/\/$/, "").split("/");
  if (!CANDIDATE_ROOTS.some((allowed) => allowed === root) || rest.length === 0 || rest.includes("..")) {
    throw new Error(`The candidate must be a directory under candidates/ or fixtures/: ${candidate}`);
  }
  return rest.join("-");
}
