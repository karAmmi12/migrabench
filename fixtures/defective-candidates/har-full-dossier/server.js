// Candidat défectueux de la comparaison HAR (#133) : le relais du legacy, dont
// la fiche ajoute au formulaire d'enregistrement le statut et la date de dépôt
// du dossier. Issue attendue : `extraDataset` et `extraDatasetOnWrites` > 0.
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
const SEND = `var all = dossier();
for (var name in all) {
  var field = document.createElement("input");
  field.type = "hidden"; field.name = name; field.value = all[name];
  document.forms["dossierForm"].appendChild(field);
}`;
const LEGACY = { host: "legacy", port: 8080 };
const port = Number(process.env.PORT);
const rewrite = (html) => (html.includes("name=\"dossierForm\"") ? html.replace("</body>", () => `<script>${READ}${SEND}</script></body>`) : html);

createRelay(LEGACY, rewrite).listen(port, () => console.log(`har-full-dossier relaying :${port}`));
