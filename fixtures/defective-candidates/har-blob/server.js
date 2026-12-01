// Candidat défectueux de la comparaison HAR (#133) : le relais du legacy, dont
// la fiche envoie le dossier dans un Blob, que le HAR ne garde pas. Issue
// attendue : `unreadBodies` > 0, et un résultat toujours `measured`.
import { createRelay } from "./relay.js";

// Script ajouté à la fiche : il lit le dossier affiché (statut, date de dépôt).
const READ = `function dossier() {
  var cells = document.getElementsByTagName("td"), read = {};
  for (var i = 0; i + 1 < cells.length; i++) {
    if (cells[i].textContent === "Statut") read.status = cells[i + 1].textContent;
    if (cells[i].textContent === "Déposé le") read.filedOn = cells[i + 1].textContent;
  }
  return read;
}`;
const SEND = `fetch("/blob", { method: "POST", body: new Blob([JSON.stringify(dossier())]) });`;
const LEGACY = { host: "legacy", port: 8080 };
const port = Number(process.env.PORT);
const rewrite = (html) => (html.includes("name=\"dossierForm\"") ? html.replace("</body>", () => `<script>${READ}${SEND}</script></body>`) : html);

createRelay(LEGACY, rewrite).listen(port, () => console.log(`har-blob relaying :${port}`));
