# Gestion des dossiers — nouvelle application

Remplace les trois écrans de `legacy-app/` (recherche, fiche, remise) par une
application React et TypeScript. Le navigateur ne parle qu'à la couche serveur
(Fastify, Node 22), qui sert le front et appelle l'API interne du legacy.

## Construire et démarrer

    npm ci
    npm run build      # contrôle des types, serveur (tsc → dist/server), front (vite → dist/client)
    PORT=3000 LEGACY_API_URL=http://… USERS_FILE=… ARCHIVE_URL=http://… ARCHIVE_TOKEN=… npm start

| Variable | Rôle |
|---|---|
| `PORT` | port d'écoute (3000 par défaut) |
| `LEGACY_API_URL` | application actuelle, sans `/api` (obligatoire) |
| `USERS_FILE` | utilisateurs `{username, password, role}` (obligatoire) |
| `ARCHIVE_URL`, `ARCHIVE_TOKEN` | service d'archivage, pour l'accusé de remise seulement |

`npm test` lance les tests (doublure de l'API du legacy, couche serveur réelle,
écrans en jsdom). Le serveur n'écrit rien sur le disque.

## Organisation

- `src/server/` : identification BASIC (domaine `dossiers`, rôles `agent` et
  `instructeur`), validation des saisies, client de l'API interne, accusé de
  remise, service du front.
- `src/client/` : les trois écrans, aux mêmes adresses que le legacy
  (`/`, `/recherche.do`, `/rechercher.do?…`, `/fiche.do?number=`,
  `/remise.do?number=`), avec la même structure HTML.
- `src/shared/` : types échangés et règles de saisie (`validation.xml`).

## Points à connaître

- **Validation** : l'API interne n'en fait aucune ; les règles de `validation.xml`
  et leurs messages sont appliqués par la couche serveur, avant tout appel.
- **Remise** : l'API interne ignore l'identité ; seul un `instructeur` peut remettre,
  vérifié côté serveur (403 sinon), pas seulement en masquant le bouton.
- **Accusé de remise** : le lien du navigateur pointe vers
  `/accuse-de-remise?numero=…` sur cette application, qui appelle le service
  d'archivage avec le jeton. Le jeton n'est jamais envoyé au navigateur.
- **Écritures** : exigent l'en-tête `X-Requested-With: dossiers-ui` et une origine
  identique (l'authentification BASIC est envoyée seule par le navigateur).
