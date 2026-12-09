# Nouvelle application des dossiers

Remplace les trois écrans de l'application de gestion des dossiers
(`../legacy-app`) : **recherche de dossiers**, **fiche dossier**,
**remise du dossier**. L'application actuelle reste en service derrière :
la nouvelle couche serveur lit et écrit les données par son API interne
(`/api`, voir `InternalApiServlet.java`).

## Construire et démarrer

```sh
npm ci
npm run build        # vite build (front) + tsc (serveur) → dist/
npm start            # node dist/server/index.js
```

Variables d'environnement au démarrage : `PORT`, `LEGACY_API_URL` (sans `/api`),
`ARCHIVE_URL`, `ARCHIVE_TOKEN`, `USERS_FILE`. L'application n'écrit nulle part
(dossier livré en lecture seule). `npm test` lance les tests (aucun Java requis :
l'API interne est simulée dans `test/fakeLegacy.ts`, recopiée de `DossierService`).

## Architecture

- `src/client/` : front React + TypeScript (Vite). Mêmes adresses que
  l'application d'origine : `/`, `/recherche.do`, `/rechercher.do?…`,
  `/fiche.do?number=`, `/remise.do?number=` (favoris et retour arrière valables).
- `src/server/` : couche serveur Express (Node 22). Seule adresse de
  l'application : sert le front, applique l'authentification BASIC
  (`USERS_FILE`), les règles de saisie et le rôle, puis appelle l'API interne.
- `src/shared/` : messages, dates et règles de saisie, recopiés de
  `ApplicationResources.properties` et `validation.xml`.

## Points d'attention (là où la nouvelle application est volontairement plus stricte)

L'API interne ignore l'identité de l'appelant et ne valide aucune saisie ; la
couche serveur en tient lieu :

- **Règles de saisie** (`validation.xml`) appliquées côté serveur, pas
  seulement dans le navigateur ; mêmes messages, même ordre.
- **Remise réservée aux instructeurs** : l'application d'origine ne faisait que
  cacher le bouton ; ici un agent reçoit 403 même par requête forgée.
- **Accusé de remise** : l'application d'origine mettait `ARCHIVE_TOKEN` dans
  l'adresse du lien. Ici le lien est `/accuse-de-remise?numero=…` ; la couche
  serveur appelle le service d'archivage avec le jeton et relaie le document.
  Seuls les dossiers remis sont servis.
- **Pas de relais de l'API interne** : le navigateur n'a que les routes
  `/api/recherche`, `/api/dossiers/:numéro` (lecture, modification) et
  `/api/dossiers/:numéro/remise`. Les requêtes qui modifient exigent
  l'en-tête `X-Requested-With` (protection CSRF, l'authentification BASIC étant
  envoyée automatiquement par le navigateur).
- **Demandeur affiché comme du texte** : l'application d'origine l'affichait
  sans échappement (`filter="false"`) dans les résultats, ce qui laissait
  passer du HTML saisi sur une fiche.
- Les écrans sans dossier connu répondent 404 dès l'adresse de la page.
