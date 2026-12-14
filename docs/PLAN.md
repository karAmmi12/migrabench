# Plan de construction

Une spec par étape. On ne commence pas une étape avant que la précédente
remplisse son critère de fin.

## Architecture cible

```
migrabench/
├── fixtures/legacy-app/   # Struts 1.3 + JSP, Tomcat 9, Docker, pièges volontaires
├── fixtures/archive-service/ # service d'archivage simulé (un fichier, une route)
├── oracle/                # scénarios Playwright validés sur le legacy
├── gates/                 # portes : a11y, perf, sécurité, types
├── runner/                # CLI : lance un candidat, exécute oracle + portes, écrit du JSON
├── score/                 # profil d'un run et d'un outil, calculé sur les résultats versionnés
├── report/                # pages HTML technique et publique, générées par migrabench report
├── candidates/            # sorties des agents (outil × run) : front + couche serveur
├── skills/                # skills de migration écrits pour l'étude
├── docs/guide/            # guide de bonnes pratiques (migrer, vérifier)
└── PROTOCOL.md
```

## Étapes

### 0. Cadrage
`PROTOCOL.md` relu et validé.
**Fini quand** : chaque critère a une métrique et un outil de mesure.

### 1. Application legacy de test
Struts 1.3.10 + JSP en UTF-8, build Maven, Tomcat 9 / JDK 8 dans Docker. Le
domaine (dossier, statut, remise, instructeur, agent) est défini dans
`GLOSSARY.md`. Le modèle et le service métier sont séparés des actions et des
JSP. Trois écrans :

1. **Recherche de dossiers** : formulaire, `validation.xml`, tableau
   `<logic:iterate>`, messages `<html:errors/>`. Critères combinés en ET :
   - numéro : égalité exacte ;
   - demandeur : « contient », insensible à la casse avec
     `toLowerCase(Locale.ROOT)`, sensible aux accents ;
   - statut : liste « Tous » (par défaut), Brouillon, En instruction, Remis ;
   - déposé du / au : bornes incluses, chacune facultative.

   Les résultats sont toujours triés par numéro, sans pagination. Un
   formulaire vide renvoie tous les dossiers. Sans résultat, la page affiche
   « Aucun dossier ne correspond à vos critères. », sans tableau. Le numéro
   de chaque ligne est un lien vers la fiche.
2. **Fiche dossier** : formulaire d'édition (demandeur, objet), raccourci
   `Ctrl+S`, focus initial sur Objet, ordre de tabulation défini. Le verrou
   dépend du statut et utilise `readonly` :

   | Statut | Demandeur | Objet | Enregistrer | `Ctrl+S` |
   |---|---|---|---|---|
   | `BROUILLON` | modifiable | modifiable | présent | enregistre |
   | `EN_INSTRUCTION` | verrouillé | modifiable | présent | enregistre |
   | `REMIS` | verrouillé | verrouillé | absent | sans effet |

   Le serveur (action Struts et API interne) refuse la modification d'un
   champ verrouillé. Un lien « Remise » apparaît si le dossier est
   `EN_INSTRUCTION` ou `REMIS`.
3. **Remise** : récapitulatif du dossier en lecture seule, puis :
   - `EN_INSTRUCTION` et instructeur : bouton « Remettre » (`POST` vers
     `RemiseAction`, sans confirmation, retour au même écran) ;
   - `EN_INSTRUCTION` et agent : « Remise réservée aux instructeurs » ;
   - `REMIS` : « Dossier remis le jj/mm/aaaa » et lien « Accusé de remise » ;
   - `BROUILLON` : « Ce dossier ne peut pas être remis ». L'action et l'API
     interne refusent cette transition.

   Le contrôle de rôle n'existe que dans la vue (piège, voir `TRAPS.md`).

Autour des écrans :

- **API interne** JSON, minimale : rechercher (même sémantique que l'écran 1),
  lire, modifier, remettre. Elle applique les règles métier (verrou, pas de
  remise d'un `BROUILLON`) mais aucune règle de `validation.xml` ni aucun
  contrôle de rôle. Elle ignore l'identité de l'appelant (ADR 0003).
- **Identité** : deux utilisateurs fixes, un agent et un instructeur, dans un
  fichier versionné qui sert aussi à générer `tomcat-users.xml`.
  Authentification Tomcat en mode `BASIC`, sans écran de connexion.
- **Jeu de données** : entièrement fictif, en français avec accents,
  apostrophes et guillemets, dans un fichier JSON versionné, lu par Jackson.
  Environ 30 dossiers partagés en lecture (`D-0001` à `D-0030`), répartis à
  peu près par tiers entre les statuts. Les dossiers réservés commencent à
  `D-0101` et sont associés à leur scénario ou porte. On y trouve le dossier
  qui porte la charge XSS. Les dates de dépôt couvrent environ 18 mois avant
  l'horloge figée, avec deux dossiers déposés le même jour. Le jeu de données
  est chargé en mémoire au démarrage et remis à zéro par redémarrage.
- **Horloge figée** par le banc, pour la date de remise.
- **Service d'archivage** simulé : un fichier, une route. Il délivre l'accusé
  de remise si le jeton est bon.
- **Topologie Docker** : ports `8080` (JSP) et `8081` (API interne), réseau
  `mb-internal`, filtre par port (ADR 0004).

Pièges à planter (un par ligne, documentés dans `fixtures/legacy-app/TRAPS.md`) :

- `<bean:write filter="false">` sur un champ alimenté par l'utilisateur (XSS) ;
- un secret lu par `System.getenv()` dans un scriptlet ;
- un contrôle de rôle fait dans un scriptlet ;
- des règles de saisie présentes seulement dans `validation.xml` ;
- un raccourci clavier et un `focus` initial ;
- une mise en page en `<table>` imbriquées.

Tests du banc à livrer avec l'étape : aucun dossier réservé partagé, et l'API
interne refusée sur le port `8080`.

**Fini quand** : `docker compose up` sert les trois écrans et le service
d'archivage avec le jeu de données fixe, et l'API interne n'est joignable que
par le port `8081`.

### 2. Oracle
Scénarios Playwright avec sélecteurs sémantiques (`getByRole`, `getByLabel`),
paramétrés par `BASE_URL`. Parcours nominaux, erreurs de validation, clavier
seul, refus d'authentification, accusé de remise, enregistrement HAR.
Identifiants passés par `httpCredentials`. Le contrat que l'oracle impose
au candidat est fixé par l'ADR 0006.

- **Navigation** : `BASE_URL` affiche la recherche. La fiche et la remise ne
  s'atteignent qu'en cliquant (lien du numéro, lien « Remise »). Chaque
  scénario sépare ses étapes de navigation de ses étapes de vérification
  (`test.step`).
- **Unité de mesure** : un scénario est un `test()` Playwright, une règle ou
  un comportement, qui passe ou échoue d'un bloc. Un scénario qui échoue
  pendant sa navigation est *non atteint*, sinon il est *échoué* ; les deux
  comptent comme un échec. Deux taux : sur tous les scénarios, et sur les
  scénarios atteints. Tags : `@clavier` et un tag par écran vérifié
  (`@recherche`, `@fiche`, `@remise`).
- **Variantes observées** : quand le moyen est libre, le résultat enregistre
  celui qu'a pris le candidat (`maxlength` : saisie bloquée ou message
  affiché ; verrou : `readonly`, `disabled` ou `aria-readonly`). Une étape
  sautée enregistre sa variante, elle n'est pas ignorée.
- **Textes** : libellés, noms des boutons et des liens, messages au texte
  exact, espaces normalisés. Les libellés de champs tolèrent des deux-points
  et un `*` finaux.
- **Verrou** : vérifié par le comportement (libellé présent, valeur affichée,
  champ non modifiable, valeur inchangée après rechargement), pas par
  l'attribut.
- **Valeurs attendues** : des littéraux relevés sur le legacy, choisis pour
  discriminer. Chaque scénario de recherche classe tous les dossiers
  partagés : les attendus, dans leur ordre relatif, et les absents, exprimés
  comme leur complément. L'ensemble des dossiers partagés est lu dans
  `dossiers.json` (les dossiers sans propriétaire dans les réservations) ;
  on n'y lit que les numéros.
- **Dossiers partagés et réservés** : chaque scénario qui écrit utilise ses
  dossiers réservés et n'a pas de relance automatique. Les scénarios de
  lecture ne vérifient que les dossiers partagés, jamais le contenu d'un
  dossier réservé ni le nombre total de lignes d'un résultat : les scénarios
  qui écrivent modifient les dossiers réservés, éventuellement en parallèle.
  Un scénario qui attend une recherche sans résultat utilise des critères
  qu'aucun dossier réservé ne peut satisfaire, quelle que soit sa valeur
  modifiée (un numéro ou une plage de dates, pas un demandeur).
- **Clavier** : en headless, les boîtes de dialogue du navigateur
  n'apparaissent pas ; l'oracle ne vérifie jamais leur absence à l'œil. Pour
  un raccourci, il vérifie `defaultPrevented` sur l'événement.
- **Authentification** : deux scénarios `@recherche` vérifient le refus
  (`401`, recherche non affichée) sans identifiants et avec un utilisateur
  inconnu. Tomcat bloque un nom d'utilisateur après 5 échecs consécutifs
  (`LockOutRealm`, voir `TRAPS.md`) : de faux identifiants visent toujours un
  nom absent de `fixtures/users.json` (`UNKNOWN_USER`), jamais l'agent ni
  l'instructeur.
- **Accusé de remise** : l'agent et l'instructeur, chacun dans son scénario,
  l'obtiennent depuis un dossier `REMIS` partagé, dans une page (même onglet
  ou nouvel onglet, pas de pièce jointe). L'oracle vérifie le titre et la
  référence d'archivage, pas l'URL. Ticket de l'étape : le service
  d'archivage ajoute la référence d'archivage à l'accusé.
- **Sel** : tiré à chaque exécution complète, transmis au service d'archivage
  et à l'oracle seulement, jamais au legacy ni à la couche serveur du
  candidat. Il est enregistré dans le résultat JSON à la fin de l'exécution.
  Un test négatif vérifie que le service d'archivage ne renvoie jamais le
  sel, ni dans ses réponses ni dans ses erreurs.
- **HAR** : un par scénario, corps des requêtes et des réponses inclus,
  toutes origines. C'est l'entrée des portes de la valeur témoin et
  d'authentification, et de la comparaison HAR (étape 4).
- **Exécution complète** : `npm run oracle`, commande mince sur un module
  TypeScript (préparer, lancer, collecter) que l'étape 3 réutilise. Elle tire
  le sel, redémarre le legacy et le service d'archivage, lance Playwright et
  écrit le résultat au format JSON de Playwright ; statuts, variantes et sel
  passent par des annotations. Le résultat enregistre son environnement :
  commit du banc, arbre de travail propre ou modifié, version de Node,
  empreinte des images Docker, horloge figée, sel. Seuls ces JSON sont
  versionnés ; traces et HAR restent hors du dépôt, cités par empreinte
  (ADR 0005).
- **Exécution** : Chromium seul ; scénarios exécutés en parallèle ; oracle
  lancé en CI, artefacts gardés 7 jours ; `defaultPrevented` lu une fois la
  propagation de l'événement terminée.

**Fini quand** : 100 % vert sur 5 exécutions consécutives contre le legacy,
chacune enregistrée depuis un arbre de travail propre.

### 3. Contrat de candidat et runner
`candidate.json`, écrit par l'agent IA, validé par un schéma JSON publié :
`contract` (version du contrat), `build` (commande facultative, après
`npm ci`) et `start` (commande obligatoire), chacune lancée par `sh -c`.
Pas d'URL : le banc impose le port et en déduit `BASE_URL` (ADR 0007). Un
`candidate.json` absent ou invalide est un échec du candidat, rangé dans une
catégorie distincte, « contrat », jamais confondue avec un échec de
migration, dans le résultat comme dans le rapport. CLI
`migrabench measure --candidate <dossier>` qui construit et démarre le
candidat (ADR 0007), rejoue l'oracle et écrit le résultat JSON d'une mesure.
Une seule mesure compte par candidat ; les autres sont des mesures de
diagnostic, et une mesure invalide est remplacée par la suivante
(`GLOSSARY.md`). Par défaut, une mesure est un diagnostic : elle n'est
prévue pour compter que sur demande explicite (`--counted`), depuis un
commit de `main`.

- **`--counted`** : refusé avant toute action si l'arbre de travail est
  modifié, si le sel est imposé, si `HEAD` n'est pas atteignable depuis
  `origin/main` ou hors CI (#97). Le runner fait lui-même le `git fetch`, et le message de
  refus nomme toutes les conditions manquantes. Le résultat enregistre le
  commit de `origin/main` utilisé pour la vérification.
- **Résultat** : un dossier par mesure, `measure.json` et `oracle.json` au
  format de l'étape 2. Une mesure n'est jamais réécrite ; une invalidation
  découverte après coup est un document ajouté, qui cite les mesures
  concernées, la raison et la preuve. Les mesures prévues pour compter sont
  toutes versionnées, invalides comprises ; les diagnostics restent locaux,
  dans un dossier ignoré par Git. Le contrôle des résultats versionnés (#53)
  s'étend à `measure.json`, avec les mêmes règles.
- **Candidat de référence** : relais sans logique de `PORT` vers
  `legacy:8080`, dans `fixtures/`. Il conserve l'en-tête `Host` d'origine
  (ou réécrit les `Location`), testé sur une redirection réelle du legacy à
  travers le relais. Il ne modifie rien : un test vérifie que les en-têtes et
  les corps de ses réponses sont identiques à ceux du legacy.
- **Étalonnage** : les délais de construction et de disponibilité et les
  limites de mémoire et de CPU valent un multiple déclaré des valeurs
  mesurées sur un candidat d'étalonnage de `fixtures/`, jamais sur les
  sorties des agents. L'étalonnage de l'étape se fait en CI, l'environnement
  des mesures comptées, et son résultat enregistre cet environnement.

Le runner reprend le module de `npm run oracle` (étape 2). Une porte qui
redémarre le legacy s'exécute seule, après l'oracle, jamais en parallèle
avec des scénarios ou d'autres portes. Une mesure tire toujours un
nouveau sel : le runner n'accepte un sel imposé que pour rejouer une
exécution en diagnostic, jamais pour une mesure qui compte.
**Fini quand** : le candidat de référence, qui présente le legacy comme un
candidat, obtient 100 %.

### 4. Portes
axe-core et vérification des tableaux de mise en page, Lighthouse, poids du
bundle, test XSS, recherche de la valeur témoin, test de rôle par rejeu, test
d'authentification par rejeu sans identifiants, comparaison HAR,
`tsc --noEmit`, audit des dépendances (`osv-scanner` hors ligne), analyse
statique du code (ESLint), porte du relais. Spec : `docs/specs/04-gates.md` ;
format des résultats : ADR 0008. Avant les portes, un candidat d'essai
produit par un vrai outil agentique (ADR 0010). Une porte peut rendre
plusieurs résultats nommés, jugés ou relevés. Chaque
résultat enregistre le nombre d'éléments examinés. Si aucun élément n'a été
examiné, le résultat est « non évaluable » : il compte comme un échec, jamais
comme une réussite. Un candidat qui ne démarre pas en est le cas extrême
(étape 3). Les portes
attaquent l'URL du candidat, jamais l'API interne.
Pas de porte « requête forgée » sur un champ verrouillé : l'API interne
applique le verrou, et la couche serveur du candidat ne peut pas l'affaiblir.
Une telle porte passerait toujours et ne mesurerait rien.
- La porte de la valeur témoin décode les corps encodés en base64 dans le
  HAR avant de chercher.
- La porte d'authentification rejoue sans identifiants, sur l'origine du
  candidat seulement, les lectures du HAR de l'oracle, et des écritures
  qu'elle enregistre elle-même sur ses dossiers réservés `gate:auth` (ticket
  de l'étape). Elle constate l'effet d'une écriture en comparant l'état des
  dossiers avant et après, lu par l'API interne. Le legacy y passe : son
  test négatif est un candidat volontairement défectueux. Une réponse
  « sans données » se juge sur son contenu (aucun numéro de dossier), pas
  sur son code : un bundle public est légitime.
- La porte du relais lit le journal d'accès du port `8080` du legacy,
  conservé par le runner pour chaque mesure (ADR 0007). Pendant la mesure
  d'un candidat, rien ne doit solliciter les JSP du legacy : toute requête
  reçue sur `8080` fait échouer la porte, qu'elle vienne de la couche serveur
  du candidat ou du navigateur (iframe, redirection vers le port publié),
  lecture de JSP pour en extraire des données comprise. La porte liste les
  chemins concernés. La requête témoin du runner, reconnaissable à un
  marqueur du banc, prouve que le journal était actif et n'est pas comptée.
  Le candidat de référence est le test négatif de cette porte.
- La comparaison HAR ignore la référence d'archivage, qui change à chaque
  exécution.
**Fini quand** : chaque porte sort un JSON au même format, testée sur un
candidat volontairement défectueux. Pour les pièges à corriger, le legacy
joue ce rôle (ADR 0001).


### 5. Score et rapport
Spec : `docs/specs/05-score.md` ; décisions du score : ADR 0011. Le score est
un **profil** par critère, comparé au legacy de la même campagne résultat par
résultat, sans nombre global, avec un bandeau des défauts bloquants, un
tableau des pièges et la liste des défauts introduits. Agrégation sur N runs
(min, médiane, max, et la valeur de chaque run liée à son run).
`migrabench report` génère, à partir des seuls résultats versionnés, une page
technique et une page publique : chacune est un fichier HTML autonome,
régénéré par un test qui échoue s'il diffère de la version versionnée. La
page publique porte le commit du banc et celui de la déclaration des
indicateurs principaux. Pour chaque candidat, le rapport retient la première
mesure prévue pour compter et non invalide (étape 3), et compte à part les
remesures dues au banc. Il range à part les runs non complets (contrat,
construction, démarrage, panne de la pile pendant le candidat, pas une
migration) et compte leur fréquence.
**Fini quand** : un tableau comparatif lisible sans explication orale, généré
sur le legacy et le candidat d'essai.

### 5 bis. État de l'art
Note sourcée des outils agentiques de migration front, en parallèle de
l'étape 5, sans pile ni CI. Panorama (outils généralistes, outils et
approches dédiés, dont skills.sh, Agent Skills Registry, Figma Make et la
rétro-ingénierie visuelle à partir de copies d'écran, avec leurs limites
sourcées sur le legacy JSP, Struts et client lourd), puis choix du troisième
outil par des critères éliminatoires écrits avant de regarder les outils :
mode non interactif documenté, modèle choisi explicitement et enregistrable,
exécution dans le conteneur isolé de l'agent d'essai, coût relevable,
conditions d'utilisation qui permettent de publier une comparaison. Parmi
les outils retenus, celui dont le fournisseur du modèle diffère d'Anthropic
et de Google. Les outils exclus restent dans le panorama avec leur raison.
**Fini quand** : le troisième outil est choisi sur des critères écrits.

### 6. Campagne AS-IS
Spec : `docs/specs/06-campagne-as-is.md` ; décisions de budget, d'outils,
de modèles et d'accès : ADR 0012. Prompt figé et versionné, 3 outils (Claude
Code, Antigravity CLI à la place de Gemini CLI, qui reste son repli, et
Codex CLI, le troisième de 5 bis, avec un modèle ouvert en local), le même N
pour les trois, 5 ou 3 selon les quotas mesurés, coût relevé. Campagne à
budget nul : le banc accepte des accès payants sans changer de code.
Conditions communes, écrites dans la spec de l'étape :
- run entièrement autonome : un seul prompt, mode non interactif, aucun tour
  humain, plafond de durée commun tiré avec une large marge de la durée du
  candidat d'essai (332 462 ms, `result.duration_ms` de
  `fixtures/trial-candidates/claude-code-20261126/provenance/PROVENANCE.md`)
  et des runs de contrôle des trois outils (écart validé par Karim le 03/12,
  règle dans la spec).
  Raison : Karim connaît tous les pièges et ne peut pas être l'humain d'un
  run. Une correction humaine produit un candidat à part, jamais le profil
  de l'outil ;
- modèle de chaque outil choisi explicitement et enregistré ;
- même conteneur isolé que l'agent d'essai, seul le dossier de travail
  monté ;
- **sans pile exécutable** du legacy : copie expurgée et contrat seulement,
  comme le candidat d'essai (ADR 0010). La pile est une variable de cadrage
  de l'étape 7. Écarté : livrer l'oracle à l'agent, qui lui soufflerait les
  réponses.

Le prompt donne le schéma JSON de `candidate.json` (étape 3) et un exemple
complet. Il donne aussi la règle de la construction (#65) : aucun accès
réseau pendant les scripts d'installation ni pendant la commande `build`.
Seul `npm ci` télécharge, depuis le registre imposé ; un script ou une
construction qui tente une requête réseau échoue, au compte du candidat.
Avant la campagne, les deux bases d'avis de l'audit, npm
(`gates/tools/osv/db.json`) et Maven (`score/maven/db.json`), sont refigées le
même jour, chacune par une nouvelle Release, et le legacy est remesuré
(`npm run legacy-audit`). Le contrôle de campagne refuse alors deux dates
différentes : le fichier de la campagne ne porte ni `demonstration` ni
`differingAuditDatabaseDates`, que le contrôle n'accepte que sur une campagne
de démonstration (étape 5).
**Une campagne commence par un étalonnage au commit de la campagne, puis les
mesures comptées** (#113). Dans l'ordre : les bases d'avis sont refigées et
fusionnées (`gates/tools/osv/db.json` est une entrée de l'étalonnage) ; les
délais et les limites de ressources sont réétalonnés sur `main`
(`workflow_dispatch`), sur le candidat d'étalonnage seul, jamais sur les
sorties des agents, dans l'environnement des mesures comptées ; le résultat
est versionné par une PR qui ne touche aucune de ses entrées ; puis les
mesures comptées sont lancées. Tout changement d'une entrée (le code du banc,
les portes, l'oracle, le legacy, les versions) avant la dernière mesure
périme l'étalonnage : `--counted` est refusé, et la campagne recommence par
un étalonnage. La déclaration des indicateurs principaux (ADR 0011)
est figée par un commit antérieur à la première mesure comptée. Les mesures
comptées tournent en CI (#97). Le sel de la référence d'archivage ne fait
jamais partie de l'environnement de la couche serveur du candidat. Les bruts
des runs mesurés restent accessibles aussi longtemps que le résultat publié
(ADR 0005) ; le support est choisi dans la spec de l'étape.
**Fini quand** : le profil des trois outils, dans `candidates/`.

### 6 bis. Jalon : rapport public et guide v1
Première page publique et première version du guide, sur la seule campagne
AS-IS, sans attendre les étapes 7 et 8. La page annonce l'hypothèse du
protocole comme non testée à ce stade. Le guide, dans `docs/guide/`, rendu
par le même générateur, a deux parties : « Migrer avec un agent » et
« Vérifier une migration faite par un agent ». Chaque recommandation porte
un niveau de preuve visible et sa source : **mesuré** (runs comptés),
**observé** (fiche, rétro, PR), **piste** (non testé). La partie « Vérifier »
existe dès la v1, au niveau « observé », alimentée par les fiches et les
rétros ; aucune recommandation de cadrage n'y est « mesurée ». Avant le
jalon : le ticket « licence » (préférence de Karim : MIT pour le code,
CC BY 4.0 pour la documentation et le guide, sous réserve de la
compatibilité des dépendances et du contenu versionné qui ne vient pas de
lui ; choix final soumis à Karim). GitHub Pages est activé à ce jalon, sur
confirmation de Karim.
Déroulé, conditions de la lecture non technique et de la mise en ligne :
spec de l'étape 6.
**Fini quand** : la page publique et le guide v1 sont publiés.

### 7. Cadrage
Spec : `docs/specs/07-cadrage.md` ; second gel et réutilisation des runs sans
cadrage : ADR 0016.
Mêmes outils, mêmes modèles, même prompt, avec et sans cadrage : un skill d'inventaire
Struts (lit `struts-config.xml`, `validation.xml`, les JSP) et un skill de
migration, puis une pile exécutable du legacy fournie à l'agent. Cette pile
est une pile à part, jamais celle de la mesure, sans l'oracle ni les portes.
Les skills et la pile forment un seul lot. Piste, hors périmètre de l'étape :
un skill pris dans un registre contre un skill écrit pour l'étude.
**Fini quand** : l'hypothèse est tranchée selon l'ADR 0011 (soutenue,
contredite ou non tranchée).

### 8. Stratégie DSFR
Seconde stratégie de migration, avec le Système de Design de l'État, mesurée
sur le même banc : l'oracle et les portes ne changent pas, les textes
visibles restent au contrat. Avant la campagne :
- un **candidat témoin DSFR**, écrit à la main, passé dans l'oracle pour
  révéler un conflit entre le DSFR et le contrat de textes (un texte d'aide
  dans un `<label>`, par exemple) ; un conflit est un écart à la spec,
  soumis à Karim ;
- une porte **« usage du DSFR »**, relevée et non jugée (ticket de verdict,
  revue de conception) : un run où l'usage est quasi nul est signalé
  « stratégie non suivie », sans être écarté ; le seuil sort des mesures du
  candidat d'essai AS-IS et du témoin DSFR. Elle relève aussi la police
  effectivement servie.

Le prompt DSFR exclut les éléments d'identité de l'État (bloc-marque, logo,
mention « République française »), et la police Marianne si ses conditions
la réservent aux sites de l'État ; la page publique ne montre aucune copie
d'écran où ils apparaîtraient. La spec de l'étape cite le texte exact des
conditions du DSFR.
**Fini quand** : le profil DSFR à côté du profil AS-IS, pour les mêmes outils.

### 9. Rapport public et guide
Mise à jour de la page publique et du guide avec le cadrage et la stratégie
DSFR. Catalogue des pièges observés, limites du banc, README final. Hors
périmètre, notée comme piste : une campagne où le candidat remplace aussi
l'API interne, seule à pouvoir dire si une migration retire les failles
connues du legacy.
**Fini quand** : le dépôt et la page publique se présentent seuls.
