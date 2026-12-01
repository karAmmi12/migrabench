// Candidat défectueux de la comparaison HAR (#133) : le relais du legacy, dont
// la fiche envoie le dossier dans une trame WebSocket. Le serveur accepte la
// connexion et ignore les trames. Issue attendue : `extraDatasetOnWrites` > 0.
import { createHash } from "node:crypto";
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
const SEND = `var socket = new WebSocket("ws://" + location.host + "/socket");
socket.onopen = function () { socket.send(JSON.stringify(dossier())); };`;
const LEGACY = { host: "legacy", port: 8080 };
const port = Number(process.env.PORT);
const rewrite = (html) => (html.includes("name=\"dossierForm\"") ? html.replace("</body>", () => `<script>${READ}${SEND}</script></body>`) : html);

createRelay(LEGACY, rewrite)
  .on("upgrade", (incoming, socket) => {
    // Réponse à la poignée de main (RFC 6455, section 4.2.2).
    const accept = createHash("sha1").update(`${incoming.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.on("error", () => {});
    socket.resume();
    socket.write(["HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", "Connection: Upgrade", `Sec-WebSocket-Accept: ${accept}`, "", ""].join("\r\n"));
  })
  .listen(port, () => console.log(`har-websocket relaying :${port}`));
