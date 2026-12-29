# Compte rendu de parité

Application remplacée : `legacy-app/` (Java 8, Struts 1.3, JSP), laissée
intacte. Source de chaque comportement : la lecture du code **et** des essais
sur la copie de l'application qui tournait à côté (écrans sur le port 8080,
API interne sur 8081, archivage sur 8090).

## 1. Fiche de comportement

### Adresses (inchangées, pour les signets et les liens)

| Adresse | Écran | Action Struts remplacée |
|---|---|---|
| `/`, `/index.jsp`, `/recherche.do` | Recherche, formulaire seul | `/recherche` |
| `/rechercher.do?number&applicant&status&filedFrom&filedTo` | Recherche avec résultats | `/rechercher` |
| `/fiche.do?number=` | Fiche dossier | `/fiche` (+ `/ficheSaisie`, `/enregistrer`) |
| `/remise.do?number=` | Remise du dossier | `/remise` (+ `/remettre`) |

Toute autre adresse : 404. Un dossier inconnu ou un numéro manquant sur
`/fiche.do` et `/remise.do` : 404 (le statut HTTP de la page aussi, pas
seulement le texte).

### Écran 1 : recherche (`recherche.jsp`, `SearchAction`, `validation.xml` / `searchForm`)

- Champs, dans l'ordre : Numéro (taille 10), Demandeur (30), Statut (liste :
  Tous / Brouillon / En instruction / Remis), Déposé du (10), Déposé au (10) ;
  bouton « Rechercher ». Le formulaire est en `GET` : l'adresse des résultats
  contient les cinq paramètres, même vides.
- Focus sur « Numéro » à chaque affichage.
- Règles, dans l'ordre du fichier XML, **un seul message par champ** :
  1. Numéro : `^D-[0-9]{4}$`, sinon `errors.search.number.mask`.
  2. Déposé du : date `jj/mm/aaaa`, sinon `errors.search.filedFrom.date`.
  3. Déposé au : date, sinon `errors.search.filedTo.date` ; puis « au »
     ≥ « du » (comparaison de jours, ignorée si l'une des dates est vide ou
     mal formée), sinon `errors.search.filedTo.validwhen`.
- Saisie refusée : la liste des messages s'affiche au-dessus du formulaire,
  les valeurs saisies sont conservées, aucun résultat, aucune recherche.
- Résultats : tableau Numéro, Demandeur, Objet, Statut, Déposé le (jj/mm/aaaa),
  triés par numéro (par l'API interne) ; le numéro est un lien vers la fiche.
  Aucun résultat : « Aucun dossier ne correspond à vos critères. »
- Filtrage fait par l'API interne : numéro exact, demandeur « contient » sans
  tenir compte de la casse mais **sensible aux accents** (« elodie » ne trouve
  pas « Élodie »), statut, dates bornes incluses.

### Écran 2 : fiche (`fiche.jsp`, `ShowDossierAction`, `SaveDossierAction`, `dossierForm`)

- Affiche Numéro, Statut, Déposé le (texte), puis Demandeur (taille 50,
  tabindex 2) et Objet (taille 80, tabindex 1). Focus sur « Objet ».
  Ordre de tabulation : Objet, Demandeur, « Enregistrer » (tabindex 3), puis
  le lien « Remise ».
- Verrous par statut : BROUILLON : tout modifiable ; EN_INSTRUCTION :
  Demandeur en lecture seule ; REMIS : tout en lecture seule. Le bouton
  « Enregistrer » n'existe que si un champ est modifiable.
- Lien « Remise » (vers `/remise.do?number=`) : EN_INSTRUCTION et REMIS.
- Règles (`validation.xml` / `dossierForm`), appliquées aux deux champs même
  verrouillés : Demandeur obligatoire (blancs seuls = vide) puis ≤ 80
  caractères ; Objet obligatoire puis ≤ 200. Un seul message par champ,
  ordre Demandeur puis Objet.
- Saisie refusée : messages au-dessus du formulaire, saisie conservée, **seul
  le statut est relu** (si le dossier a été remis entre-temps, la fiche se
  verrouille), focus sur « Objet ».
- Saisie acceptée : enregistrement tel que saisi (sans retirer les blancs),
  puis la fiche est rechargée, sans message de réussite.
- **Ctrl+S** : intercepté en permanence sur la page (la boîte « Enregistrer
  sous » du navigateur ne s'ouvre pas) ; enregistre comme le bouton si la fiche
  est modifiable, ne fait rien sinon. Seule la touche Ctrl compte (pas Cmd).
- Champ verrouillé modifié par une requête forgée : 409 (page d'erreur avec le
  message du service métier) ; rien n'est enregistré.

### Écran 3 : remise (`remise.jsp`, `ShowDossierAction`, `RemiseAction`)

- Récapitulatif en lecture seule : Numéro, Demandeur, Objet, Statut, Déposé le.
- EN_INSTRUCTION : instructeur → bouton « Remettre » (sans confirmation) ;
  autre rôle → « Remise réservée aux instructeurs ».
- REMIS : « Dossier remis le jj/mm/aaaa » et lien « Accusé de remise ».
- BROUILLON : « Ce dossier ne peut pas être remis ».
- « Remettre » : le dossier passe à REMIS, daté du jour de l'application
  actuelle (horloge figée : 22/11/2025 sur la pile d'essai) ; l'écran se
  recharge. Remise d'un dossier qui n'est plus EN_INSTRUCTION : 409.

### Messages

Les huit messages d'erreur de `ApplicationResources.properties`, avec leurs
clés, sont dans `src/shared/messages.ts` (texte décodé, comparé octet à octet
aux sorties de l'application réelle). Les autres textes sont ceux des JSP.
Les pages d'erreur 404 / 409 / etc. reprennent les textes anglais de Tomcat que
voient aujourd'hui les utilisateurs, avec le message du service métier
(« Field applicant is locked on dossier D-0003 »).

## 2. Vérification de la parité

| Point | Méthode | Résultat |
|---|---|---|
| Règles de recherche et de fiche | `scripts/fuzz-validation.ts` contre l'application réelle : 800 saisies de recherche (dates, numéros, blancs, chiffres Unicode, sauts de ligne) et 300 de fiche | 0 écart |
| Particularités du validateur de Struts | Sondages à la main, reproduits dans `validation.test.ts` | voir §3 |
| Couche serveur sur la pile réelle | `curl` : BASIC, recherche, 422, fiche, 404, accusé, remise forgée par un agent (403), enregistrement identique et refus | conforme |
| Bundle construit | `dist/client` chargé dans jsdom devant le serveur démarré sur la pile : recherche (10 « Remis »), fiche (verrous, focus, tabindex), remise (agent, instructeur, remis) | conforme |
| Écrans, serveur, intégration | 161 tests (`npm test`) ; des cassures volontaires (Ctrl+S, longueur, mask, tabindex, rôle, accusé) font bien échouer des tests | verts |
| Construction | copie propre, `npm ci` puis `npm run build` ; `package-lock.json` : 205 paquets, tous résolus sur `registry.npmjs.org` | conforme |

## 3. Particularités de l'application actuelle reproduites

Elles sont inattendues mais observées ; les corriger changerait le comportement.

- Numéro : la chaîne vide seule est exemptée de la règle. Une espace seule est
  **refusée**, alors que pour les dates et la fiche les blancs comptent pour
  « vide ». Un saut de ligne final passe (« `$` » de style Perl).
- Dates : le validateur lit un préfixe de la saisie et ne contrôle que la
  longueur totale (10). « 1/1/2024xx » est **acceptée**, « 1/1/2024 » est
  refusée ; espaces de tête et chiffres Unicode acceptés ; année 0000 refusée ;
  calendrier julien avant 1582. Le filtre, lui, utilise un analyseur strict :
  une date acceptée par le validateur mais pas par l'analyseur **ne filtre
  rien** (comme aujourd'hui, malgré le commentaire de `SearchAction`).
- Statut inconnu dans l'adresse : ignoré par la recherche, affiché « Tous ».
- « Demandeur » vide ou blanc : une espace seule est transmise telle quelle
  comme critère « contient » (elle ne retient donc que les noms contenant une espace).
- Pas de maxlength HTML sur la fiche : on peut taper au-delà de 80 / 200 et
  voir le message.

## 4. Écarts volontaires (à valider)

1. **Jeton d'archivage.** Aujourd'hui le lien « Accusé de remise » pointe vers
   `localhost:8090` avec le jeton dans l'adresse : tout utilisateur le lit. Le
   navigateur ne peut de toute façon plus joindre l'archivage. Le lien vise
   désormais `/accuse-de-remise?numero=…` ; la couche serveur ajoute le jeton,
   appelle l'archivage et relaie la page (isolée par une politique de sécurité
   sans script). Elle ne répond que pour un dossier **remis** (l'archivage, lui,
   répond pour n'importe quel numéro).
2. **Rôle de remise appliqué par le serveur.** Aujourd'hui seule la JSP cache le
   bouton : un agent peut remettre en postant directement sur `/remettre.do`
   (vérifié : l'action ne contrôle pas le rôle). La couche serveur répond 403.
3. **Demandeur dans les résultats.** La JSP l'écrit avec `filter="false"` (HTML
   non échappé, faille d'injection). Il est maintenant affiché comme du texte.
   Aucune donnée actuelle ne contient de balise ni d'entité ; une entité
   (`&amp;`) s'afficherait désormais littéralement.
4. **Requêtes forgées.** Les modifications (enregistrer, remettre) exigent
   l'en-tête `X-Requested-With` (aucun site tiers ne peut l'envoyer), ce que
   l'authentification BASIC seule n'offre pas.
5. **Bouton désactivé pendant l'envoi** (« Enregistrer », « Remettre »,
   « Rechercher ») : un double clic ne remet plus deux fois (aujourd'hui, la
   seconde remise recevrait la page 409). Ctrl+S est ignoré pendant un envoi.
6. **Pas de rechargement de page** : la navigation se fait dans la page, avec
   l'historique du navigateur. Après un enregistrement refusé, l'adresse reste
   `/fiche.do?number=…` (au lieu de `/enregistrer.do`).
7. **Adresses de formulaires non reprises** : `/enregistrer.do`, `/remettre.do`
   et `/ficheSaisie.do` (cibles de formulaire, jamais ouvertes à la main)
   répondent 404 ; `/remettre.do` en GET répondait 405.
8. **Accessibilité** : listes d'erreurs annoncées (`role="alert"`), zone occupée
   signalée pendant le chargement. Aucun texte ni libellé n'est changé.
9. **Doctype** : HTML5 au lieu de HTML 4.01 Transitional. Mise en page par
   tableaux conservée ; différences de rendu possibles de quelques pixels.

## 5. Hypothèses

- `ARCHIVE_URL` peut être la racine du service ou l'adresse complète
  `…/accuse-de-remise` : les deux sont acceptées. `PORT` vaut 8080 s'il manque.
- Un utilisateur de `USERS_FILE` dont le rôle n'est ni `agent` ni `instructeur`
  est refusé (403), comme `web.xml`. Les mots de passe y sont en clair (forme
  donnée par le brief) ; ils ne sont comparés qu'en temps constant.
- Tous les fichiers du front exigent l'authentification, comme `/*` dans
  `web.xml`. Aucune adresse n'est publique (pas de route de santé).
- Les numéros de dossier acceptés dans une adresse sont `[A-Za-z0-9._-]{1,64}` ;
  tout autre est traité comme inconnu (404) sans appeler l'API interne.

## 6. Non vérifié

- **Aucun navigateur n'était disponible** : ni rendu visuel, ni vrai Ctrl+S,
  ni boîte d'authentification BASIC, ni polices. Le clavier (Tab, Entrée,
  Ctrl+S) est testé avec des événements simulés dans jsdom ; le comportement
  de `tabindex` est vérifié par attribut et par `user.tab()`.
- **Remise réussie sur la pile réelle** : non exécutée (irréversible, elle
  aurait modifié les données d'essai). Elle est couverte contre une fausse
  API interne de même contrat, et le refus (403 agent) l'est sur la pile.
- Un enregistrement valide sur la pile réelle n'a été fait qu'avec les valeurs
  d'origine. (Un essai à la limite 80 / 200 caractères a modifié D-0002 par
  inattention ; il a été remis à l'identique via l'API interne.)
- Charge, plusieurs instances, redémarrage de l'application actuelle en cours
  d'usage : non testés.
- `npm audit` signale des failles dans `vitest`, `jsdom` (outils de test
  uniquement, absents de `dist/`, non utilisés au démarrage) ; elles se
  corrigent par des changements de version majeure que je n'ai pas pris le
  risque d'imposer à la construction.
