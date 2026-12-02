# Rétro de l'étape 4 · Portes

Période : du 25/11 à 16:56 (fusion de la PR #117, clôture de l'étape 3) au
02/12 à 05:23 (fusion de la PR #192, étalonnage versionné de #100). Tickets
de l'étape : #124 à #138, puis #153, #158, #160, #166, #168, #169 et #180,
soit 22 tickets dont 21 fermés. Tickets hors étape de la même période : #78,
#100, #112, #115, #149, #156, #163, #172, #174, #179, #184, #187 et #189.

Sources des chiffres :
- **PR** : API REST de GitHub (`repos/karAmmi12/migrabench/pulls`), relevée le
  02/12 : 42 PR créées ou fusionnées depuis le 25/11 à 15:57 (UTC), de #119 à
  #192, toutes fusionnées.
- **CI** : toutes les exécutions créées entre le 25/11 à 15:57 et le 02/12 à
  04:24 (UTC), soit 764 exécutions et 1 227 jobs non ignorés, relevées le
  02/12 par `gh api …/actions/runs` puis `…/runs/<id>/jobs`. Une durée est
  `completed_at − started_at` d'un job. C'est une durée réelle, pas des
  minutes facturées, que GitHub arrondit à la minute supérieure par job. Les
  jobs parallèles de « Mesures » s'additionnent : c'est du temps de runner,
  pas une durée d'attente.
- **Le reste** : les fiches citées, les issues citées et, pour le
  fonctionnement à trois, la description qu'en donne Karim.

## Ce qui a marché

- **Le critère de fin est tenu, porte par porte.** Les douze portes du plan
  ont chacune leur ticket fermé et sa fiche : relais (#124), accessibilité
  (#128), XSS (#129), valeur témoin (#130), rôle (#131), authentification
  (#132), comparaison HAR (#133), Lighthouse (#134), poids du bundle (#135),
  `tsc` (#136), audit (#137) et ESLint (#138). Chacune sort un résultat au
  format de l'ADR 0008, avec son test négatif. Pour les pièges à corriger, le
  legacy, présenté par le candidat de référence, joue ce rôle (ADR 0001).
  Dernière exécution complète du job « Mesures », tous groupes verts :
  [exécution 46798981127](https://github.com/karAmmi12/migrabench/actions/runs/46798981127),
  au commit `390f089` de la PR #191, dont l'arbre est celui de `5e25353` sur
  `main`.
- **Le fil traceur d'abord, encore.** #124 a posé le format, le registre et
  une première porte. Les onze portes suivantes s'y sont branchées sans
  refonte du registre.
- **Un vrai candidat avant les portes.** Le candidat d'essai de Claude Code
  (#126), produit depuis la copie expurgée du legacy (#125), a servi de
  fixture à la vague 2 (#134 à #138). Sa sortie brute et chaque correction
  restent dans l'historique de `main` (merge commit, ADR 0010).
- **Les fixtures sont copiées de vraies mesures dès le premier test.** #115 a
  converti les quatorze fixtures écrites de mémoire avant l'expiration des
  artefacts. Les portes sont ensuite parties de `tests/real-fixtures.ts`.
  Deux valeurs écrites de mémoire ont encore été rattrapées avant la fusion :
  le message de `docker kill` d'un faux `docker`, relevé par la revue
  ([#112](../journal/112-client-docker-run-bloque.md)), et le GUID WebSocket
  de la RFC 6455 ([#169](../journal/169-page-ne-joint-pas-run-server.md)).
- **Les contournements par le candidat ont été cherchés, et fermés.** Ce
  sont les points qui pouvaient faire passer un candidat défectueux, ou le
  faire échapper au score :
  - corps de réponse non lu par la valeur témoin (#153, #158) ;
  - navigateur du banc joignable par le candidat (#160) ou par ses pages
    (#169), qui pouvait transformer un échec en mesure invalide (#168) ;
  - fichiers renommés hors de la vue d'ESLint (#180) ;
  - lock falsifié, vide ou remplacé par `npm-shrinkwrap.json` pour l'audit
    (#137) ;
  - `tsconfig.json` qui ne vérifie rien, `.tsbuildinfo` forgé, `noCheck` pour
    `tsc` (#136).
- **La revue séparée a trouvé ce que l'agent n'avait pas vu.** Sur les trois
  PR qu'elle a relues, Gemini (dans Antigravity) a trouvé 13 erreurs sur la
  PR #176 (3 pour le bundle, 10 pour `tsc`), 4 bloquants et 3 points sur la
  PR #177, et 1 bloquant et 2 points sur la PR #178. Chacune a été corrigée
  avec un test rouge d'abord. Source : fiches
  [#135](../journal/135-poids-bundle-resultat-releve.md),
  [#136](../journal/136-porte-tsc-noemit.md),
  [#137](../journal/137-audit-dependances-osv-scanner.md) et
  [#138](../journal/138-analyse-statique-eslint.md).
- **Les trous de portée de la CI ont été bouchés dès qu'un cas les a
  montrés.** « Mesures » a sauté la PR #183 de #166, qui ne changeait que
  `gates/`. #184, #187 et #189 ont ajouté à ses chemins `gates/` et ses
  imports, les données lues à l'exécution, puis `oracle/` en entier, chacun
  avec un test qui relève les chemins dans le code.

## Le fonctionnement à trois

Pendant l'étape, trois agents ont travaillé en même temps :
- **claude**, dans la copie principale du dépôt ;
- **claude2**, dans le worktree `migrabench-130` ;
- **agy**, Gemini dans Antigravity, pour la revue de conception des tickets
  de verdict et pour les revues séparées des PR #176, #177 et #178.

Ce qui l'a rendu possible :
- une session par ticket, avec tout l'état dans l'issue, la spec, la fiche
  et la PR ;
- le travail autonome jusqu'à la fusion (décision du 25/11, PR #121) ;
- un verrou du banc commun à toutes les copies (#92), et tenu par `npm test`
  (#94).

Ce qu'il a coûté :
- **La pile est une seule pile pour tous les worktrees.** 19 des 34 fiches
  de la période relatent un refus `refused-lock` ou une mesure
  `stack-not-from-this-copy`. Les causes relevées :
  - une autre session tenait le verrou du banc : fiches
    [#131](../journal/131-porte-role-par-rejeu.md),
    [#132](../journal/132-porte-authentification-sans-identifiants.md),
    [#134](../journal/134-lighthouse-resultat-releve.md),
    [#163](../journal/163-mesures-paralleles-vitest-verrou.md),
    [#179](../journal/179-pile-reconstruite-plateforme-construction.md),
    [#180](../journal/180-extensions-sans-casse-scripts-node.md) et
    [#184](../journal/184-mesures-sur-gates-fiche-166.md). Pour #131, les
    mesures ont été lancées en CI par `workflow_dispatch` faute de pouvoir
    mesurer en local ; pour #163, un test n'a pas pu être vu rouge avant son
    code ;
  - la pile avait été reconstruite depuis l'autre copie : dans
    [#100](../journal/100-etalonner-demarrage-sous-charge.md), la session du
    worktree `migrabench-130` reconstruisait la pile par `npm test`, et les
    mesures locales sortaient `stack-not-from-this-copy` ;
  - un `vitest` lancé directement, donc sans verrou, depuis l'autre
    worktree : une mesure en cours est sortie invalide
    (`marker-out-of-place`, [#134](../journal/134-lighthouse-resultat-releve.md),
    [#163](../journal/163-mesures-paralleles-vitest-verrou.md)) ;
  - le dossier `.claude/` dans le contexte de construction : un fichier
    d'état de session a fait refuser quatre mesures locales
    ([#156](../journal/156-exclure-claude-contexte-pile.md)) ;
  - un commit ou une modification de la copie elle-même pendant une mesure
    ([#100](../journal/100-etalonner-demarrage-sous-charge.md),
    [#132](../journal/132-porte-authentification-sans-identifiants.md)).
- **Trois tickets en sont nés** : #156 (`.claude/` hors du contexte), #163
  (Vitest refusé hors de `npm test`) et #179 (`npm test` reconstruit une pile
  venue d'une autre copie, sous le verrou). Ils réduisent les erreurs, pas
  l'attente : deux sessions qui mesurent ou testent passent toujours l'une
  après l'autre.
- **La revue de conception n'a été formalisée qu'en fin d'étape.** La règle
  d'arrêt avant le code sur un ticket de verdict est entrée dans `CLAUDE.md`
  avec #179, le 01/12. Elle a servi à #133 et à #100, revus le 02/12. Avant,
  les cas non tranchés étaient décidés par Karim en cours de ticket : #128,
  #129, #134 et #169 en portent la décision en commentaire, et #153, #158 et
  #172 sont des corrections après coup de règles déjà fusionnées.
- **Durée des sessions et temps d'attente du verrou** : non relevés. Aucun
  chiffre de temps humain ou de temps de session n'est donné ici.

## Ce qui a coûté

- **CI : 3 168 min de jobs sur la période**, soit 3,7 fois les 848 min de
  l'étape 3, réparties ainsi :

  | Job | Durée cumulée |
  |---|---|
  | Mesures / `measures` (tous groupes) | 2 182 min |
  | Oracle / `proof` | 262 min |
  | Tests du banc / `tests` | 255 min |
  | Oracle / `oracle` | 189 min |
  | Étalonnage / `calibration` | 131 min |
  | Autres jobs | 149 min |

  « Mesures » en porte 69 %. `main` en porte 368 min. Les branches les plus
  coûteuses sont `feat/100-calibrate-under-load` (372 min),
  `feat/138-static-analysis-gate` (313 min) et
  `feat/137-dependency-audit-gate` (297 min).
- **Échecs en CI** : 85 min de jobs ont échoué, et 118 min de jobs ont été
  annulées. Sur les 764 exécutions, 26 ont échoué et 53 ont été annulées.

- **Le job « Mesures » a frôlé son délai.** 39 min 47 s pour 45 min
  ([exécution 46015618324](https://github.com/karAmmi12/migrabench/actions/runs/46015618324),
  PR #162), avant que #132 n'y ajoute ses mesures. #163 l'a découpé en jobs
  parallèles ; chaque groupe reconstruit la pile, soit environ 1 min 20 s de
  plus par groupe. Source :
  [fiche #163](../journal/163-mesures-paralleles-vitest-verrou.md).
- **Maven Central en panne le 26/11** : deux constructions du legacy ont
  échoué (#145, #147), débloquées par une relance. #149 garde depuis le dépôt
  Maven en cache. Source : [fiche #149](../journal/149-cache-depot-maven.md).
- **Des règles de verdict corrigées après leur fusion** :
  - la valeur témoin, deux fois : un corps non lu (#153), puis tout corps
    absent sauf type sans intérêt connu (#158) ;
  - la porte d'authentification, qui faisait échouer un numéro recopié de
    l'URL demandée (#172) ;
  - la porte de rôle, réalignée sur la règle différentielle de #132 (#166) ;
  - la porte ESLint, qui ne lisait ni `evil.JS` ni les scripts sans
    extension (#180) ;
  - le navigateur du banc : #160 ouvrait la voie à #168, qui ouvrait celle de
    #169.
- **#124 a pris trois PR** (#141, #142 et #143) : le format et la porte, puis
  la cause propre d'une porte arrêtée par le délai de la phase, puis la
  preuve de `restartLegacy()` sous un faux `docker`.
- **Une fiche citait un commit disparu.** La fiche de #166 citait des mesures
  sur `ad7df2c`, qui n'existe plus ; #184 l'a corrigée sur les mesures de
  `71d7dcf`, lancées à la main. Source :
  [fiche #184](../journal/184-mesures-sur-gates-fiche-166.md).
- **Une régression introduite par une correction de revue.** La correction
  du premier bloquant de `tsc` ne comptait plus une directive en fin de
  ligne ; la relecture ciblée de Gemini sur `4d1497b` l'a trouvée. Source :
  [fiche #136](../journal/136-porte-tsc-noemit.md).

## Règles adoptées pendant l'étape

- **Travail autonome jusqu'à la fusion**, avec ses conditions de fusion, ses
  cas d'arrêt et l'attente de la CI. Origine : décision de Karim du 25/11,
  PR #121 ; attente de la CI bornée par un lanceur `perl`, #174.
- **Une PR qui versionne un candidat d'essai se fusionne en merge commit.**
  Origine : #126, décision de Karim du 26/11 (ADR 0010).
- **Un corps de réponse absent du HAR rend la valeur témoin non évaluable**,
  sauf fuite trouvée ailleurs et sauf type sans intérêt connu. Origine :
  #153 (26/11), inversée par #158 (27/11), écrite dans `GLOSSARY.md` et
  `PROTOCOL.md`.
- **Un navigateur du banc injoignable rend la mesure invalide**
  (`bench-browser-unreachable`), et rien ne sert le banc sans jeton là où une
  page du candidat peut le joindre. Origine : #168 et #169, après #160.
- **Une valeur est liée à la session si une nouvelle session de même droit en
  reçoit une autre au même endroit** (règle différentielle), une seule fois
  dans `gates/transplant.ts`. Origine : #132, étendue à la porte de rôle par
  #166.
- **On n'écarte jamais un fichier sur un critère que le candidat contrôle.**
  Origine : décision de Karim du 01/12, #180.
- **La fiche s'écrit une fois** ; les résultats de la CI se citent dans la
  description de la PR. Quand une revue séparée prévue existe, elle tient
  lieu des deux revues de l'agent. Origine : #174.
- **Les erreurs d'une revue séparée entrent dans la fiche, dans le commit qui
  les corrige.** Origine : décision de Karim du 01/12, pendant la PR #176.
- **Revue de conception avant le code** pour un ticket de verdict : les cas
  que la spec ne tranche pas sont listés une fois dans l'issue, puis l'agent
  s'arrête. Origine : #179, le 01/12.
- **`npm test` reconstruit lui-même une pile venue d'une autre copie**, sous
  le verrou du banc, et Vitest refuse de démarrer hors de `npm test`.
  Origines : #163 et #179.
- **« Mesures » se lance dès que change ce qui peut changer un verdict** :
  `gates/` et ses imports, les données lues à l'exécution, `oracle/`.
  Origines : #184, #187 et #189.
- **Les règles de preuve sont regroupées** dans une section de `CLAUDE.md`,
  avec « un contrôle qui n'a rien examiné est non évaluable » et « toute
  affirmation sur un outil externe se vérifie sur sa documentation ou une
  vraie exécution ». Origine : PR #122.

## Ce qu'on change pour l'étape 5

- **Revue de conception dès le premier ticket.** Le score décide des
  verdicts : chaque ticket du score commence par la liste des cas non
  tranchés, revue par agy avant le code. Les questions déjà posées par les
  fiches y entrent d'emblée :
  - poids des résultats relevés (Lighthouse, bundle, HAR) ;
  - poids des résultats non évaluables ;
  - gravités d'axe ;
  - `security/detect-object-injection` ;
  - seuils Lighthouse ;
  - `candidateUsage` pour dire « tué par sa limite » ;
  - `oracle.summary` absent.
- **Une seule session sur la pile à la fois, ou une pile par copie.** Le
  verrou empêche les erreurs, pas l'attente ni les mesures refusées pour
  reconstruction. Une pile par worktree (nom de projet Compose et ports
  propres) supprimerait les collisions, au prix des ressources. À trancher
  avant de relancer deux sessions qui mesurent.
- **Toujours `npm run stack:up` juste avant une mesure locale, arbre
  inchangé jusqu'à sa fin.** Leçon de #100 et #132.
- **La portée de « Mesures » suit le score dès sa première PR.** Si le score
  est calculé dans le job, ses chemins y entrent avec leur test, sans
  attendre qu'un job saute.
- **Une rétro écrite à chaque clôture d'étape**, dans ce dossier.

## Reste ouvert

### Issues ouvertes, à trancher par Karim

Chaque issue porte une proposition ; aucune n'est tranchée ici.

- **#127 · Second candidat d'essai (Gemini CLI), facultatif**
  (`ready-for-human`). Il ne bloque aucune porte, et les portes ont écrit
  leurs fixtures sur le candidat de #126. Proposition : le fermer comme non
  retenu pour l'étape 4, et en faire si besoin un candidat d'essai de
  l'étape 6.
- **#123 · Spec de l'étape 4** (`ready-for-agent`). C'est le parent des
  tickets de l'étape. Proposition : le fermer avec la clôture, la spec restant
  versionnée dans `docs/specs/04-gates.md`.
- **#97 · Provenance des mesures comptées** (`ready-for-agent`). En cours
  chez claude2 (worktree `migrabench-130`, branche
  `feat/97-counted-measure-provenance`, revue de conception postée dans
  l'issue). Non touché ici.
- **#100, suite : « Mesures » sur l'étalonnage versionné.** `6db4b83`
  versionne l'étalonnage sous charge, qui fait passer les limites du
  démarrage à `provisional: false`. « Mesures » n'a pas tourné sur la PR #192
  (job sauté : `results/calibration/` n'est pas dans ses chemins). La dernière
  exécution verte est sur l'arbre de `5e25353`, avec des limites
  provisoires. Proposition : un `workflow_dispatch` de « Mesures » sur
  `main` avant le premier ticket de l'étape 5, avec la dépense de minutes
  que cela suppose.
- **#55 · Outil de mutation pour l'oracle et les portes**
  (`ready-for-agent`). Reporté « au début de l'étape 4 », il n'a pas été
  fait : chaque porte a prouvé son test négatif par un candidat défectueux
  ou par des mutations faites à la main (#115, #136). Proposition : le
  garder pour l'étape 5, où le score aura besoin de témoins ; sinon le
  fermer.
- **#113 · Validité d'un étalonnage jugée sur le contenu**
  (`ready-for-agent`). Proposition : le traiter avant l'étape 6, qui
  réétalonne avant toute mesure comptée.
- **#108 · `migrabench calibrate` interrompu proprement**
  (`ready-for-agent`). L'étalonnage sous charge de #100 est plus long, donc
  plus exposé à une interruption qui laisse un verrou orphelin.
  Proposition : le traiter tôt dans l'étape 5, en ticket léger.
- **#118 · `docker inspect` et `docker rm --force` sans délai**
  (`needs-triage`). Lecture de code, jamais observé. Proposition :
  `ready-for-agent`, priorité basse.
- **#111 · Plafond des délais de l'oracle pour les mesures de diagnostic**
  (`needs-triage`). Le découpage de « Mesures » en groupes (#163) a desserré
  la contrainte. Proposition : `wontfix` tant qu'aucun groupe n'approche son
  délai, sinon `ready-for-agent`.
- **#89 · Répartir les relevés d'étalonnage sur plusieurs jobs**
  (`needs-triage`). Proposition : le rattacher à l'étape 6, avec le
  réétalonnage avant la première mesure comptée.

### Portes et verdict

- La valeur témoin ne voit ni un JS jamais demandé pendant l'oracle, ni une
  obfuscation volontaire (XOR, découpage, hexadécimal), ni un texte servi
  sous `image/png`. — [#130](../journal/130-porte-valeur-temoin.md),
  [#158](../journal/158-corps-absent-type-sans-interet.md)
- Porte XSS : une écriture de l'écran précédent arrivée après le clic compte
  contre l'écran jugé ; une recherche qui affiche le numéro sans lien rend
  `executed/search` non évaluable. — [#129](../journal/129-porte-xss-trois-ecrans.md)
- Portes par rejeu :
  - un corps ni formulaire ni JSON est rejoué tel quel ;
  - un jeton calculé par le navigateur rend `role-replay` non évaluable,
    prouvé en unitaire seulement ;
  - un cookie effacé par `Expires` reste dans le jar ;
  - un numéro posté puis recopié par une page de refus fait encore échouer
    `auth-read` ;
  - une fuite partielle (statut, date, champ reformaté) passe ;
  - le contrôle du rôle prend la session de l'agent pour cible ;
  - `replayRecorded` et `replayUnit` gardent une boucle voisine.

  — [#131](../journal/131-porte-role-par-rejeu.md),
  [#132](../journal/132-porte-authentification-sans-identifiants.md),
  [#166](../journal/166-porte-role-regle-differentielle.md),
  [#172](../journal/172-numero-recopie-url-pas-fuite.md)
- ESLint ne lit pas un fichier lancé par `node x.txt` ni un script `sh` qui
  relance `node` ; l'audit ne lit que le `package-lock.json` de la racine. —
  [#180](../journal/180-extensions-sans-casse-scripts-node.md),
  [#137](../journal/137-audit-dependances-osv-scanner.md)
- `tsc` compte les contournements sur tout le dossier remis (tests, `dist/`,
  `.d.ts` compris) ; aucune sortie d'agent avec `tsconfig.json` à la racine
  ne l'a encore éprouvée. — [#136](../journal/136-porte-tsc-noemit.md)
- Un bundle compressé par le serveur du candidat n'a pas encore été mesuré.
  — [#135](../journal/135-poids-bundle-resultat-releve.md)
- La copie expurgée garde deux indices hors commentaires, à trancher avant
  l'étape 6. — [#125](../journal/125-copie-expurgee-legacy-candidat-essai.md)

### Navigateur du banc

- Un navigateur fermé pendant qu'il affiche une page du candidat reste
  compté contre lui. — [#168](../journal/168-navigateur-banc-injoignable.md),
  [#169](../journal/169-page-ne-joint-pas-run-server.md)
- La passerelle ne contrôle que la première requête d'une connexion. —
  [#160](../journal/160-isoler-serveur-playwright-jeton.md)
- `remote.PlaywrightServer` est une API interne, à revérifier à chaque
  montée de Playwright. — [#169](../journal/169-page-ne-joint-pas-run-server.md)
- Un Chromium lancé dans une préparation coupée par son délai reste ouvert
  jusqu'à la recréation de la pile. — [#134](../journal/134-lighthouse-resultat-releve.md)

### Étalonnage et limites

- Les délais des portes et de la phase `gates` sont des valeurs de
  conception, et les outils des portes (`tsc`, ESLint, audit) gardent les
  limites de la construction. — [#100](../journal/100-etalonner-demarrage-sous-charge.md),
  [#124](../journal/124-format-registre-porte-relais.md)
- Les étalonnages ne portent pas encore la plateforme de construction. —
  [#179](../journal/179-pile-reconstruite-plateforme-construction.md)

### CI et outillage

- `oracle/` et `fixtures/legacy-app/` en entier lancent « Mesures », même
  pour un fichier sans effet sur un verdict ; le relevé des imports ne suit
  que les imports relatifs. — [#187](../journal/187-mesures-sur-donnees-des-portes.md),
  [#189](../journal/189-mesures-sur-code-oracle.md)
- `npm test` reconstruit la pile même quand les tests lancés n'y touchent
  pas. — [#179](../journal/179-pile-reconstruite-plateforme-construction.md)
- Tout dossier d'outil local à la racine, hors de `.dockerignore`, ferait
  bouger l'empreinte de la pile comme `.claude/`. —
  [#156](../journal/156-exclure-claude-contexte-pile.md)
- La clé du cache Maven ne suit que le `pom.xml`. —
  [#149](../journal/149-cache-depot-maven.md)
- Le contrôle de la fiche juge sa forme, pas son fond. —
  [#174](../journal/174-alleger-processus-fiche-attente-ci.md)
