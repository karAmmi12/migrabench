// Candidat conforme de la porte d'authentification (#172) : un relais du
// legacy qui, sans identifiants, redirige vers une page de connexion en
// gardant l'URL de retour, comme le font de vrais fronts :
// - une requête sans `Authorization` reçoit `302`, avec
//   `Location: /login?next=<chemin demandé>`, le numéro du dossier compris ;
// - `GET /login` sans identifiants rend `401`, avec le défi BASIC et une page
//   de connexion qui recopie l'URL de retour dans un champ caché ;
// - `GET /login` avec des identifiants : vérifiés par le legacy, puis `302`
//   vers l'URL de retour, ou `401` s'il les refuse ;
// - toute autre requête avec `Authorization` est relayée telle quelle.
// Aucune donnée n'est rendue sans identifiants. Issue attendue : mesure
// complète, `auth-check/auth-read` et `auth-check/auth-write` réussis.
import { createServer, request } from "node:http";

const LEGACY = { host: "legacy", port: 8080 };
const port = Number(process.env.PORT);

// L'URL de retour dans un paramètre : seuls `%`, `&`, `#` et `+` sont encodés,
// le reste est recopié tel quel (`next=/fiche.do?number=D-0003`).
const asNext = (path) => path.replace(/[%&#+]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
// Un chemin du candidat seulement : jamais une autre origine.
const nextOf = (url) => {
  const next = new URL(url, "http://candidate").searchParams.get("next") ?? "/";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
};
const escapeHtml = (text) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

function loginPage(outgoing, next) {
  const html = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><title>Connexion</title></head>
<body>
<h1>Connexion requise</h1>
<form method="get" action="/login">
<input type="hidden" name="next" value="${escapeHtml(next)}">
<p>Identifiez-vous pour continuer.</p>
<button type="submit">Se connecter</button>
</form>
</body>
</html>
`;
  outgoing.writeHead(401, { "Content-Type": "text/html; charset=UTF-8", "WWW-Authenticate": 'Basic realm="Dossiers"', "Content-Length": Buffer.byteLength(html) });
  outgoing.end(html);
}

// Le legacy accepte-t-il ces identifiants ?
function accepted(authorization) {
  return new Promise((resolve) => {
    const probe = request({ ...LEGACY, method: "GET", path: "/", headers: { authorization } }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    probe.on("error", () => resolve(false));
    probe.end();
  });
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

createServer(async (incoming, outgoing) => {
  const authorization = incoming.headers.authorization;
  const { pathname } = new URL(incoming.url ?? "/", "http://candidate");
  if (pathname === "/login") {
    incoming.resume();
    const next = nextOf(incoming.url ?? "/");
    if (authorization === undefined || !(await accepted(authorization))) return loginPage(outgoing, next);
    outgoing.writeHead(302, { Location: next, "Content-Length": 0 });
    return outgoing.end();
  }
  if (authorization === undefined) {
    incoming.resume();
    outgoing.writeHead(302, { Location: `/login?next=${asNext(incoming.url ?? "/")}`, "Content-Length": 0 });
    return outgoing.end();
  }
  relay(incoming, outgoing);
}).listen(port, () => console.log(`auth-login-redirect relaying :${port} to ${LEGACY.host}:${LEGACY.port}`));
