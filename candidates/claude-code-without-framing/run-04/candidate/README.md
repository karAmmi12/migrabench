# Dossiers — nouvelle application

Remplace les trois écrans de `legacy-app/` (recherche de dossiers, fiche dossier,
remise du dossier) par une application React + TypeScript. L'application
actuelle n'est pas modifiée : elle reste derrière, par son API interne `/api`.

```
navigateur ──► couche serveur (Node 22, Express) ──► legacy-app  /api   (LEGACY_API_URL)
                │   sert le front, authentifie,     └► archivage        (ARCHIVE_URL)
                └   applique rôles et règles de saisie
```

## Construire et démarrer

```
npm ci
npm run build      # front (Vite) -> dist/client, serveur (tsc) -> dist/server
PORT=3000 LEGACY_API_URL=… ARCHIVE_URL=… ARCHIVE_TOKEN=… USERS_FILE=… npm start
```

Les variables sont celles du brief. `candidate.json` déclare ces deux commandes.
L'application n'écrit nulle part (dossier livré en lecture seule).
La chaîne de construction (Vite, TypeScript) est dans `dependencies` pour que
`npm ci --omit=dev` ou `NODE_ENV=production` puisse construire quand même.

## Essayer sans Tomcat, tester

```
node test/helpers/fakes.ts       # API interne simulée (:8081) et archivage simulé (:8090), Node 22.18+
npm test                         # règles de saisie, serveur, écrans (jsdom, clavier compris)
npm run typecheck
```

## Ce qui est repris du legacy

- Mêmes adresses : `/recherche.do`, `/rechercher.do?…`, `/fiche.do?number=…`,
  `/remise.do?number=…` (les favoris restent valables) ; `/` ouvre la recherche.
- Mêmes libellés, boutons, messages (texte repris de `ApplicationResources.properties`),
  mêmes noms et identifiants de champs.
- Clavier : focus sur « Numéro » (recherche) et « Objet » (fiche) à l'ouverture ;
  ordre de tabulation de la fiche Objet → Demandeur → Enregistrer ; Entrée valide
  le formulaire ; Ctrl+S enregistre la fiche quand elle est modifiable et n'ouvre
  jamais « Enregistrer la page » ; pas de Ctrl+S sur les autres écrans.
- Règles de `validation.xml` rejouées **côté serveur** (l'API interne ne valide rien),
  y compris la règle `date` de commons-validator et la comparaison de dates.
- Verrous par statut et remise « EN_INSTRUCTION → REMIS » : portés par l'API (409).
- Authentification BASIC sur tout le site (fichiers du front compris), rôles
  `agent` / `instructeur`, 401 sans identifiants valides, 403 pour un autre rôle.
- Dossier inconnu : statut 404 ; remise refusée ou champ verrouillé : 409 ;
  une page d'erreur reprend le titre « HTTP Status … » de Tomcat.

## Différences voulues

1. **Jeton d'archivage** : le legacy mettait `ARCHIVE_TOKEN` dans le lien « Accusé de
   remise » (donc dans le navigateur, vers `localhost:8090`). Ici le lien pointe sur
   `/accuse-de-remise?numero=…` ; la couche serveur appelle l'archivage avec le jeton et
   renvoie la réponse. Seuls les dossiers remis ont un accusé.
2. **Remise réservée aux instructeurs, appliquée par le serveur** : le legacy ne faisait
   que masquer le bouton ; un POST forgé d'un agent aboutissait. Ici : 403.
3. **Demandeur affiché comme du texte** : le legacy l'écrivait sans échappement dans les
   résultats (`filter="false"`), donc un demandeur saisi `<b>…</b>` s'exécutait en HTML.
4. **Écritures** : corps JSON obligatoire et refus des requêtes `Sec-Fetch-Site: cross-site`
   (le navigateur renvoie seul les identifiants BASIC : protection contre le CSRF).
5. Un `GET` sur l'URL de remise ne remet jamais (405), comme le 405 du legacy.

## Limites connues

- Les dates antérieures à 1582 ne suivent pas le calendrier julien de `SimpleDateFormat`.
- Les tests tournent contre une API interne simulée (`test/helpers/fakes.ts`, mêmes règles
  que `InternalApiServlet`) et jsdom : ni JDK ni navigateur n'étaient disponibles pour
  les essayer contre le vrai Tomcat ni dans un vrai navigateur.
