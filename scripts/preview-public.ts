// Écrit l'aperçu de la page publique sur les runs de contrôle (#240) dans
// .probes/, hors de Git et jamais sous site/.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examplePreview } from "../report/preview.ts";
import { ROOT } from "../shared/root.ts";

const target = join(ROOT, ".probes/public-preview.html");
mkdirSync(join(ROOT, ".probes"), { recursive: true });
writeFileSync(target, examplePreview(ROOT));
console.log(target);
