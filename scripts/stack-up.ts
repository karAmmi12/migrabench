// `npm run stack:up` : démarre la pile de développement avec un sel tiré pour
// elle, et l'écrit dans .dev-archive-salt pour que `npm test` le relise.
// Ce sel de développement ne sert jamais à une exécution mesurée (README).
// Le verrou du banc est tenu pendant le démarrage ; s'il est tenu par un autre
// outil du banc, refus avec le code 4, avant d'écrire le sel.
// Les images portent le label de l'empreinte de leur contexte (#102).
import { acquireBenchLockOrExit } from "../shared/bench-lock.ts";
import { buildStack } from "./stack-build.ts";

const lock = acquireBenchLockOrExit({ tool: "stack-up" });
let status: number;
try {
  status = await buildStack();
} finally {
  lock.release();
}
if (status !== 0) {
  console.error("docker compose up failed");
  process.exit(status);
}
