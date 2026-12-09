# Gestion des dossiers — nouvelle application

Remplace les trois écrans de `legacy-app/` (recherche de dossiers, fiche dossier, remise du
dossier) par une application React et TypeScript. L'application actuelle reste en service et
n'est pas modifiée : la nouvelle couche serveur lit et écrit les données par son API interne
(`/api`).

## Construire et démarrer

```sh
npm ci
npm run build     # dist/server (tsc) et dist/client (vite)
node dist/server/index.js
```

Variables d'environnement au démarrage : `PORT`, `LEGACY_API_URL` (sans `/api`), `ARCHIVE_URL`,
`ARCHIVE_TOKEN`, `USERS_FILE`. Rien n'est écrit sur le disque au démarrage.
`candidate.json` donne les commandes à l'hébergement.

Les outils de construction (TypeScript, Vite) sont dans `dependencies` : la construction
réussit même si `npm ci` est lancé avec `NODE_ENV=production`. Les outils de test sont dans
`devDependencies`.

## Architecture

- `src/client/` : le front (React 19, react-router). Trois écrans, aux adresses de l'application
  actuelle : `/recherche.do`, `/rechercher.do?…`, `/fiche.do?number=…`, `/remise.do?number=…`
  (`/` ouvre la recherche).
- `src/server/` : la couche serveur, Node 22 sans framework (`node:http`). Elle sert le front,
  identifie les utilisateurs (BASIC, `USERS_FILE`), applique les règles de saisie, appelle l'API
  interne et relaie l'accusé de remise. Le navigateur ne parle qu'à elle.

| Route de la couche serveur | Rôle |
|---|---|
| `GET /api/dossiers?number&applicant&status&filedFrom&filedTo` | recherche (dates `jj/mm/aaaa`) ; 422 + `errors` si la saisie est refusée |
| `GET /api/dossiers/:number` | lecture, avec le rôle de l'utilisateur |
| `PUT /api/dossiers/:number` | enregistrement `{applicant, subject}` ; 422 (saisie), 409 (champ verrouillé) |
| `POST /api/dossiers/:number/remise` | remise, réservée au rôle `instructeur` (403 sinon) ; 409 si pas en instruction |
| `GET /accuse-de-remise?numero=` | accusé de remise, relayé depuis le service d'archivage |

## Ce qui est repris de l'application actuelle

- Libellés, messages d'erreur (identiques à `ApplicationResources.properties`, vérifiés par un
  test), boutons, titres, bandeau.
- Règles de `validation.xml`, y compris leurs particularités : un numéro ou une date faits
  seulement de blancs ne sont pas une erreur ; le demandeur et l'objet blancs sont refusés ;
  « Déposé au » doit être postérieur ou égal à « Déposé du » (comparé par année, mois, jour) ;
  les longueurs (80, 200) se comptent comme en Java. Les champs n'ont pas d'attribut
  `maxlength` : un texte trop long est signalé par le message, comme aujourd'hui.
- Verrous par statut (le service métier les applique toujours : 409), bouton « Enregistrer »
  absent quand rien n'est modifiable, lien « Remise » pour `EN_INSTRUCTION` et `REMIS`.
- Clavier : focus initial sur « Numéro » (recherche) et « Objet » (fiche), y compris après
  chaque recherche ou enregistrement ; ordre de tabulation de la fiche Objet (1), Demandeur
  (2), Enregistrer (3), puis le lien « Remise » ; Entrée valide un formulaire ; Ctrl+S
  enregistre la fiche si elle est modifiable et n'ouvre jamais « Enregistrer sous » sur la
  fiche (même quand le dossier est remis), mais garde sa fonction de navigateur sur les autres
  écrans.
- Remise sans confirmation ; messages « Remise réservée aux instructeurs », « Ce dossier ne
  peut pas être remis », « Dossier remis le … ».

## Écarts voulus

- **Jeton d'archivage** : l'écran de remise actuel met `ARCHIVE_TOKEN` dans le lien « Accusé de
  remise » (donc dans le navigateur), vers une adresse `localhost:8090` que le navigateur ne
  joint pas. Ici le lien pointe vers la couche serveur, qui interroge le service d'archivage
  avec le jeton et relaie le document, pour un dossier remis seulement.
- **Rôle pour la remise** : l'action actuelle `POST /remettre.do` ne vérifie pas le rôle (seul
  l'affichage du bouton le fait) et l'API interne ignore l'identité. La couche serveur refuse la
  remise (403) à un utilisateur qui n'est pas `instructeur`.
- **Demandeur échappé** : la recherche actuelle affiche le demandeur sans échappement HTML
  (`filter="false"`). Le texte est ici toujours affiché tel quel, jamais interprété.
- Requêtes d'écriture : corps JSON et origine vérifiés (l'authentification BASIC est jointe par
  le navigateur même depuis un autre site).
- Textes ajoutés là où l'application actuelle affichait une page d'erreur Tomcat : « Dossier
  introuvable. », « Le service des dossiers est momentanément indisponible… », et le refus
  409 (« L'enregistrement est refusé… », « La remise est refusée… »).

## Tests

`npm test` (Vitest) : règles de saisie, couche serveur et écrans (jsdom), contre une doublure
de l'API interne (`tests/fakes.ts`) qui reprend ses routes, ses codes et le service métier.
Non lancés par la construction.
