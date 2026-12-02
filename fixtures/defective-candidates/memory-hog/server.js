// Candidat défectueux « dépasse sa mémoire pendant l'oracle » (#100, témoin
// de `candidateUsage`). Il répond à la vérification de disponibilité, qui ne
// demande pas de HTML, puis, à la première page qu'un navigateur demande,
// alloue de la mémoire jusqu'à être tué par la limite du service
// `candidate`. Issue attendue : mesure complète, l'échec compté contre lui
// (règle 7), aucun scénario réussi, et `candidateUsage.oomKilled`.
//
// Borne de sûreté : il s'arrête à 3 Gio. Sous une limite plus haute (le
// plafond de sécurité, 4 Gio), il survit, et le témoin échoue : il exige
// une limite plus basse, celle d'un étalonnage versionné.
import { createServer } from "node:http";

const CHUNK = 64 * 1024 ** 2;
const CEILING = 3 * 1024 ** 3;
const held = [];

createServer((request, response) => {
  if (!(request.headers.accept ?? "").includes("text/html")) {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("ready\n");
    return;
  }
  // Buffer.alloc remplit chaque bloc : ses pages sont réellement occupées.
  for (let total = 0; total < CEILING; total += CHUNK) held.push(Buffer.alloc(CHUNK, 1));
  response.writeHead(500);
  response.end();
}).listen(Number(process.env.PORT));
