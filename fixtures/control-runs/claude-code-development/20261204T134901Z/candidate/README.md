# Dossiers — nouvelle application

Remplace les trois écrans de l'application actuelle (recherche, fiche, remise)
par un front React/TypeScript servi par une couche serveur Node 22 (Express).
Le navigateur ne parle qu'à cette couche ; elle appelle l'API interne `/api` de
l'application actuelle (`LEGACY_API_URL`) et le service d'archivage.

```
npm ci && npm run build   # construit dist/server et dist/client
node dist/server/index.js # démarre (voir candidate.json)
npm test                  # 87 tests : règles, couche serveur, écrans
npm run typecheck
```

Variables au démarrage : `PORT`, `LEGACY_API_URL`, `ARCHIVE_URL`,
`ARCHIVE_TOKEN`, `USERS_FILE` (voir `brief.md`). Rien n'est écrit sur disque.

## Organisation

- `src/shared/` : règles communes — statuts et verrous, dates, messages,
  validation de la saisie.
- `src/server/` : authentification BASIC (`USERS_FILE`), client de l'API
  interne, routes `/bff/*`, accusé de remise, service du front.
- `src/client/` : les trois écrans. Les adresses sont celles de l'application
  actuelle (`/recherche.do`, `/rechercher.do?…`, `/fiche.do?number=…`,
  `/remise.do?number=…`), donc les favoris continuent de marcher.

## Points à connaître

- **La validation de la saisie est dans la couche serveur.** Dans l'application
  actuelle elle n'existe que dans `validation.xml` : l'API interne accepte tout.
  Les messages sont identiques, mot pour mot.
- **L'accusé de remise passe par la couche serveur** (`/accuse-de-remise?numero=`).
  La JSP actuelle met `ARCHIVE_TOKEN` dans l'adresse du lien, donc dans la page :
  ici le jeton ne quitte jamais le serveur, et seuls les dossiers remis sont servis.
- **« Remise réservée aux instructeurs » est appliquée côté serveur.** Avant,
  seule la JSP cachait le bouton ; l'action acceptait la requête d'un agent.
- **Le demandeur est affiché comme du texte.** La JSP actuelle l'affichait sans
  échappement dans les résultats de recherche.
- Les écritures exigent l'en-tête `X-Requested-With` (et refusent
  `Sec-Fetch-Site: cross-site`) : l'authentification BASIC est renvoyée par le
  navigateur toute seule, un autre site ne doit pas pouvoir écrire à la place
  de l'utilisateur.
- Les erreurs que Tomcat affichait sans mise en forme (404, 409, 502) ont un
  court message en français sur un écran « Erreur ».
