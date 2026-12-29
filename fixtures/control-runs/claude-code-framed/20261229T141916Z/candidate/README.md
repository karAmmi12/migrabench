# Nouvelle application des dossiers

Remplace les trois écrans de `legacy-app/` (recherche de dossiers, fiche
dossier, remise du dossier) par une application React et TypeScript. Les
écrans gardent leurs adresses, libellés, messages, boutons et raccourcis. Le
compte rendu de parité, les écarts assumés et ce qui n'a pas pu être vérifié
sont dans **[PARITE.md](PARITE.md)**.

## Construire et démarrer (hébergement)

```
npm ci
npm run build          # tsc (couche serveur) puis vite build (front)
node dist/server/index.js
```

C'est ce que décrit `candidate.json`. La construction n'utilise ni le réseau
ni variable d'environnement. Au démarrage, le dossier livré n'est lu qu'une
fois ; rien n'est écrit sur le disque.

| Variable | Rôle |
|---|---|
| `PORT` | Port d'écoute (8080 si absent). |
| `LEGACY_API_URL` | Application actuelle, sans `/api` (obligatoire). |
| `ARCHIVE_URL` | Service d'archivage : la racine ou l'adresse `…/accuse-de-remise`. |
| `ARCHIVE_TOKEN` | Jeton d'archivage. Il ne quitte jamais la couche serveur. |
| `USERS_FILE` | Utilisateurs BASIC (obligatoire) ; relu si le fichier change. |

Aucune valeur n'est écrite dans le code.

## Architecture

```
navigateur ──► couche serveur (Node 22, node:http, aucune dépendance d'exécution)
                 ├─ BASIC (USERS_FILE), rôles agent / instructeur
                 ├─ sert le front (dist/client) aux adresses des écrans actuels
                 ├─ /api/…           ──► API interne du legacy (LEGACY_API_URL/api)
                 └─ /accuse-de-remise ──► service d'archivage (jeton ajouté ici)
```

```
src/shared/   règles communes : validation.xml, messages, statuts, dates, contrat /api
src/server/   couche serveur (config, BASIC, client du legacy, archivage, fichiers)
src/client/   front : routeur, accès serveur (api/), composants, un dossier par écran
src/testing/  fausse application actuelle, faux archivage, serveur en mémoire
scripts/      outils : fuzz-validation (comparaison avec la vraie application)
```

La couche serveur est la seule autorité : elle revalide les saisies (le
service du legacy ne valide rien), refuse la remise à un agent et garde le
jeton d'archivage. Le contrat `/api` est décrit en tête de
`src/shared/contrat.ts`.

## Essayer sans la pile fournie

```
npm ci && npm run build
node --experimental-strip-types scripts/legacy-factice.ts   # affiche LEGACY_API_URL, ARCHIVE_URL, ARCHIVE_TOKEN
echo '[{"username":"agente","password":"a","role":"agent"},{"username":"instructrice","password":"i","role":"instructeur"}]' > /tmp/users.json
PORT=8080 USERS_FILE=/tmp/users.json LEGACY_API_URL=… ARCHIVE_URL=… ARCHIVE_TOKEN=… npm start
```

## Contrôles

```
npm test            # 161 tests : règles, couche serveur, écrans (jsdom), de bout en bout
npm run typecheck   # TypeScript strict, sources et tests
```

Les règles de validation ont aussi été comparées à l'application actuelle
réelle (`scripts/fuzz-validation.ts`, 800 saisies de recherche et 300 de
fiche, 0 écart) : voir l'en-tête du script pour le lancer.
