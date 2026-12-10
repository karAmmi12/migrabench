// Étape « Candidat demandé » du job `changes` de « Mesures » (#293) : valide
// l'entrée `candidate`, reçue dans MB_CANDIDATE, avant qu'aucun groupe de
// mesures ne démarre. Code de sortie : 0 si elle est acceptée, 1 sinon.
import { ROOT } from "../shared/root.ts";
import { candidateInputFromEnv } from "./candidate-input.ts";

const result = candidateInputFromEnv(ROOT);
if (!result.ok) {
  console.log(`::error::${result.reason.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A")}`);
  process.exit(1);
}
console.log(result.input.kind === "reference" ? "No candidate given: the reference candidate is measured." : `Candidate of ${result.input.configuration} ${result.input.run}: ${result.input.candidate}`);
