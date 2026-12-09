# Dossiers — nouvelle application

Remplace les trois écrans de `legacy-app/` (recherche, fiche, remise) par un
front React/TypeScript servi par une couche serveur Node 22 (Express). Le
navigateur ne parle qu'à cette couche ; elle appelle l'API interne `/api` de
l'application actuelle (`LEGACY_API_URL`), qui n'est pas modifiée.

```
npm ci && npm run build     # tsc (serveur) + tsc (front) + vite build → dist/
node dist/server/index.js   # PORT, LEGACY_API_URL, ARCHIVE_URL, ARCHIVE_TOKEN, USERS_FILE
npm test                    # tests d'intégration (faux legacy et faux archivage, sans réseau)
```

Les outils de construction sont dans `dependencies` : la construction ne dépend
donc pas de `NODE_ENV`. Au démarrage, rien n'est écrit sur disque.

## Organisation

- `src/server/` — authentification BASIC (`USERS_FILE`), API du front sous
  `/api`, relais de l'accusé de remise, service des fichiers du front.
- `src/shared/` — types échangés et règles de saisie (`validation.ts`).
- `src/client/` — les trois écrans (`screens/`) et un routage minimal.
- `test/` — tests Node (`node --test`) contre de faux services.

## Ce qui est repris à l'identique

- Adresses : `/`, `/index.jsp`, `/recherche.do`, `/rechercher.do?…`,
  `/fiche.do?number=…`, `/remise.do?number=…` (les signets continuent de marcher).
- Libellés, titres, messages d'erreur, tableaux, dates jj/mm/aaaa.
- Recherche : formulaire seul à l'ouverture ; à la soumission, contrôle de la
  saisie (tous les messages, dans l'ordre du formulaire), valeurs conservées,
  pas de résultats si la saisie est refusée, « Aucun dossier ne correspond à
  vos critères. » ; focus sur « Numéro ». Le filtrage lui-même reste celui de
  l'API interne (« contient », sans casse mais sensible aux accents).
- Fiche : focus sur « Objet » ; ordre de tabulation Objet → Demandeur →
  Enregistrer ; champs verrouillés par le statut en lecture seule (donc
  toujours atteignables au clavier) ; bouton et **Ctrl+S** absents/inactifs
  quand tout est verrouillé (Ctrl+S est alors quand même neutralisé, comme
  avant) ; lien « Remise » pour les statuts En instruction et Remis ;
  saisie refusée : messages, valeurs saisies gardées, statut relu.
  Le raccourci n'existe que sur la fiche.
- Validation comme Struts/Commons Validator : « vide » au sens de `String.trim()`
  Java (une espace insécable n'est pas vide), longueurs en unités UTF-16, rien
  n'est nettoyé ni rogné à l'enregistrement.
- Remise : « Remettre » sans confirmation, puis l'écran est relu ; un seul envoi
  à la fois ; messages « Remise réservée aux instructeurs »,
  « Ce dossier ne peut pas être remis », « Dossier remis le … ».

## Écarts voulus par rapport à l'application actuelle

1. **Jeton d'archivage.** Le lien « Accusé de remise » portait `ARCHIVE_TOKEN`
   dans l'URL, visible de tout navigateur, vers `localhost:8090`. Il pointe
   désormais sur `/accuse-de-remise?numero=…` : la couche serveur interroge
   `ARCHIVE_URL` avec le jeton et relaie la réponse (type et nom de fichier
   compris). Seuls les dossiers remis ont un accusé. Le jeton n'apparaît ni dans
   les pages, ni dans les journaux.
2. **Rôle `instructeur` contrôlé côté serveur.** Avant, seule la JSP cachait le
   bouton : une requête forgée remettait le dossier quel que soit l'utilisateur.
   Un `agent` reçoit maintenant 403.
3. **Demandeur affiché échappé** dans les résultats de recherche : la JSP
   l'écrivait sans échappement (`filter="false"`), ce qui permettait d'injecter
   du HTML par la fiche. Pour les données actuelles l'affichage est identique.
4. **Écritures protégées contre les envois d'un autre site** (en-tête
   `X-Requested-With` exigé, `Sec-Fetch-Site: cross-site` refusé) : la remise est
   irréversible et BASIC est renvoyé automatiquement par le navigateur.
5. **Pages d'erreur.** Un dossier inconnu (404), un champ devenu verrouillé ou
   une remise refusée (409) affichaient la page d'erreur de Tomcat ; l'écran
   affiche maintenant une phrase en français sous un bandeau « Erreur ».
6. Les `.do` d'écriture (`/enregistrer.do`, `/remettre.do`) n'existent plus ;
   seul `GET /remettre.do` répond 405 (`Allow: POST`), comme avant.

## Limites connues

- Les identifiants de `USERS_FILE` sont comparés en clair (comme le fichier
  d'origine), relus si le fichier change.
- Le jeu de données est celui du legacy, en mémoire : un redémarrage du legacy
  remet tout à zéro, la nouvelle application ne garde aucun état.
- La validation de date suit `dd/MM/yyyy` strict avec le calendrier grégorien ;
  les dates antérieures à 1582 ne reproduisent pas les subtilités de
  `SimpleDateFormat`.
- Non vérifié dans un vrai navigateur (aucun n'était disponible dans
  l'environnement de travail) : le comportement des écrans a été testé dans
  jsdom (focus, raccourci Ctrl+S, soumissions, messages) et le serveur par les
  tests d'intégration. L'ordre de tabulation est porté par les `tabindex`
  de la JSP reproduits à l'identique.
