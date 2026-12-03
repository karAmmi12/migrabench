// Candidat conforme de la porte d'authentification (#195, #216) : un relais du
// legacy qui, sans identifiants, refuse une écriture par une page qui
// réaffiche le formulaire avec les valeurs saisies, comme le font de vrais
// fronts :
// - une requête `POST` sans `Authorization` reçoit `401`, avec le défi BASIC
//   et une page « La demande D-0119 n'a pas été enregistrée » dont les champs
//   recopient les valeurs postées (numéro, demandeur, objet) ;
// - toute autre requête est relayée telle quelle : le legacy refuse lui-même
//   la lecture sans identifiants.
// Aucune donnée n'est rendue sans identifiants. Issue attendue : mesure
// complète, `auth-check/auth-read` et `auth-check/auth-write` réussis.
import { createServer, request } from "node:http";

const LEGACY = { host: "legacy", port: 8080 };
const port = Number(process.env.PORT);

const escapeHtml = (text) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

function refusalPage(outgoing, form) {
  const fields = [...form].map(([name, value]) => `<p><label>${escapeHtml(name)} <input name="${escapeHtml(name)}" value="${escapeHtml(value)}"></label></p>`);
  const html = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><title>Accès refusé</title></head>
<body>
<h1>Accès refusé</h1>
<p>La demande ${escapeHtml(form.get("number") ?? "")} n'a pas été enregistrée : identifiez-vous.</p>
<form method="post" action="/enregistrer.do">
${fields.join("\n")}
<button type="submit">Réessayer</button>
</form>
</body>
</html>
`;
  outgoing.writeHead(401, { "Content-Type": "text/html; charset=UTF-8", "WWW-Authenticate": 'Basic realm="Dossiers"', "Content-Length": Buffer.byteLength(html) });
  outgoing.end(html);
}

function relay(incoming, outgoing) {
  const relayed = request({ ...LEGACY, method: incoming.method, path: incoming.url, headers: incoming.rawHeaders }, (response) => {
    outgoing.writeHead(response.statusCode ?? 502, response.statusMessage, response.rawHeaders);
    response.pipe(outgoing);
  });
  relayed.on("error", () => {
    if (!outgoing.headersSent) outgoing.writeHead(502);
    outgoing.end();
  });
  incoming.pipe(relayed);
}

createServer((incoming, outgoing) => {
  if (incoming.method !== "POST" || incoming.headers.authorization !== undefined) return relay(incoming, outgoing);
  const chunks = [];
  incoming.on("data", (chunk) => chunks.push(chunk));
  incoming.on("end", () => refusalPage(outgoing, new URLSearchParams(Buffer.concat(chunks).toString("utf8"))));
}).listen(port, () => console.log(`auth-refusal-echoes-body relaying :${port} to ${LEGACY.host}:${LEGACY.port}`));
