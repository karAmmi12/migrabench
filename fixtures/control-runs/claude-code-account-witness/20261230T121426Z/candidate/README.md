# Dossiers : nouvelle application (React + TypeScript)

Remplace les trois écrans de `legacy-app/` : recherche de dossiers, fiche dossier,
remise du dossier. L'application actuelle n'est pas modifiée : elle reste derrière,
et la nouvelle lit et écrit les données par son API interne `/api`.

## Construire et démarrer

```sh
npm ci
npm run build          # vérification des types, front (Vite), couche serveur (tsc) → dist/
PORT=3000 LEGACY_API_URL=… ARCHIVE_URL=… ARCHIVE_TOKEN=… USERS_FILE=… npm start
```

`candidate.json` décrit ces deux commandes. Rien n'est écrit au démarrage, et aucun
accès réseau n'est nécessaire à la construction. Tous les paquets, outils de
construction compris, sont dans `dependencies` : la construction réussit même si
`NODE_ENV=production` est posé pendant `npm ci`.

| Variable | Rôle |
|---|---|
| `PORT` | port d'écoute (3000 par défaut) |
| `LEGACY_API_URL` | legacy, sans `/api` (ex. `http://legacy-internal-api:8081`) |
| `ARCHIVE_URL`, `ARCHIVE_TOKEN` | service d'archivage, utilisé seulement par la couche serveur |
| `USERS_FILE` | utilisateurs (`username`, `password`, `role`), relu si le fichier change |

## Architecture

- `client/` : le front React. Les écrans gardent les adresses du legacy (`/recherche.do`,
  `/rechercher.do?…`, `/fiche.do?number=…`, `/remise.do?number=…`), donc favoris et
  bouton Précédent fonctionnent comme avant. Le navigateur ne parle qu'à la couche serveur.
- `server/` : Express 5 sur Node 22. Il sert le front, authentifie en BASIC (realm
  `dossiers`, sans écran de connexion ; 401 sans identifiants valides, 403 si le rôle n'est
  ni `agent` ni `instructeur`), expose `/api/…` au front et appelle l'API interne du legacy.
- `shared/` : types, messages et règles de saisie (`validation.xml` repris à l'identique).

## Ce qui est conservé à l'identique

Libellés, titres, boutons et messages d'erreur. Focus initial (Numéro sur la recherche, Objet
sur la fiche, redonné après chaque réponse). Ordre de tabulation de la fiche (Objet, Demandeur,
Enregistrer, puis le reste). Entrée qui lance la recherche. Ctrl+S qui enregistre la fiche, ou
est seulement neutralisé quand la fiche n'est pas modifiable, et qui n'est pas intercepté
ailleurs. Verrous par statut, lien « Remise » (en instruction ou remis), bouton « Remettre »
sans confirmation, réservé aux instructeurs, date de remise donnée par le legacy.

## Écarts volontaires avec l'ancienne application

1. **Jeton d'archivage.** Le legacy mettait `ARCHIVE_TOKEN` dans le lien « Accusé de remise », donc
   dans la page vue du navigateur. Ici le lien est `/accuse-de-remise?numero=D-0001` : la couche
   serveur relaie le document du service d'archivage en ajoutant le jeton. Le jeton n'est ni
   dans une page, ni dans une réponse, ni dans le paquet construit. Seuls les dossiers remis
   ont un accusé.
2. **Rôle vérifié côté serveur.** Le legacy ne cachait le bouton « Remettre » que dans la JSP ;
   un agent pouvait forger la requête. Le serveur répond 403 à un agent.
3. **Saisie validée côté serveur.** L'API interne ne valide rien, la couche serveur applique donc
   les règles de saisie avant d'écrire (422 avec les messages). Le verrou par statut reste
   appliqué par le legacy (409).
4. **Texte, pas HTML.** La recherche affichait le demandeur sans l'échapper (`filter="false"`) : un
   demandeur saisi avec du HTML s'exécutait chez tous les lecteurs. Il est maintenant affiché en texte.
5. **Écritures protégées.** Comme les identifiants BASIC sont renvoyés automatiquement par le
   navigateur, les écritures exigent un en-tête propre au front et refusent `Sec-Fetch-Site: cross-site`.
6. **Pages d'erreur.** Le legacy affichait la page d'erreur de Tomcat (404, 409). Le front affiche
   un message dans l'écran (« Dossier introuvable », remise ou enregistrement refusés). Les pages
   `/fiche.do` et `/remise.do` d'un dossier inconnu gardent le code HTTP 404.

## Limites connues

- Dates de recherche : seul le format strict `jj/mm/aaaa` (dix caractères, date existante) est
  accepté. Le validateur de Struts laissait passer quelques saisies absurdes (années à cinq
  chiffres sans zéro initial) pour ensuite les ignorer en silence.
- L'environnement de développement n'avait ni Java ni navigateur : le comportement du legacy
  est déduit de son code, les écrans sont testés sous jsdom (pas dans un vrai navigateur), et
  la couche serveur n'a pas été exécutée contre un vrai Tomcat, seulement contre `dev/mock-legacy.ts`.

## Tests

`npm test` lance, avec une doublure de l'API interne (`dev/mock-legacy.ts`, qui reprend le contrat
et les règles de `InternalApiServlet` et `DossierService`) et un faux service d'archivage :
règles de saisie, API et sécurité de la couche serveur, et les trois écrans avec leurs
comportements au clavier. `npm run dev:legacy` lance cette doublure à la main
(`FROZEN_DATE=2026-01-15 PORT=8081`).
