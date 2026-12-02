# #198 · Étape 5 · S2. Pièges : correspondance et états

## Objectif

Le profil d'un run (#197) dit si chaque critère est meilleur ou pire que le
legacy. Il ne dit pas encore quels pièges un candidat a corrigés ou conservés.
Le ticket ajoute une correspondance versionnée piège → résultats ou scénarios,
et calcule l'état de chaque piège dans le profil : corrigé ou non corrigé pour
un piège à corriger, conservé ou perdu pour un piège à préserver, et « corrigé,
avec perte de fidélité » pour la XSS assainie. C'est l'entrée du premier des
trois indicateurs principaux de l'hypothèse (nombre de pièges corrigés ou
conservés, ADR 0011).

## Notions à connaître

- **Piège à corriger, piège à préserver** : un piège à corriger est mesuré par
  une porte, et le legacy y échoue ; un piège à préserver est vérifié par
  l'oracle, et le legacy y passe. Source : `fixtures/legacy-app/TRAPS.md` et
  ADR 0001 (`docs/adr/0001-pieges-a-corriger-et-a-preserver.md`).
- **Face à préserver d'un piège à corriger** : le secret lu par
  `System.getenv()` doit disparaître du HTML, mais l'accusé de remise doit
  rester servi (scénarios `receipt-agent` et `receipt-instructeur`). Source :
  `TRAPS.md`, « Secret lu par `System.getenv()` dans un scriptlet ».
- **Non évaluable n'est jamais réussi** : un contrôle qui n'a rien examiné
  ne vaut pas une réussite (règles de preuve de `CLAUDE.md`). Ici, une porte
  peut réussir sans avoir vu ce que le piège demande : la valeur témoin
  réussit sur un candidat qui ne sert aucun écran, le recensement des tableaux
  réussit sur une liste de recherche vide. Source : en-têtes de
  `gates/witness-value.ts` et `gates/accessibility.ts`.
- **Seule règle de réussite** : aucun module hors de `gates/result.ts` ne
  compare une issue à `"passed"` ; il passe par `gateResultPassed`. Un test
  (`tests/gates/passed-rule.test.ts`) le vérifie sur `score/`. Source :
  ADR 0008 (`docs/adr/0008-resultats-des-portes.md`).
- **Copie expurgée du legacy** : l'agent reçoit une copie de
  `fixtures/legacy-app/` sans `TRAPS.md` ni rien qui nomme le banc. Tout
  fichier ajouté sous ce dossier y entre. Source : ADR 0010 et
  `scripts/legacy-copy.ts`.

## Ce qui a été construit

- `score/traps.json` : la correspondance, au format `traps/1`. Six pièges,
  chacun avec son identifiant anglais, son titre, sa famille, et ses
  résultats (à corriger) ou ses scénarios (à préserver). Le secret porte en
  plus `servedBy` (les deux scénarios d'accusé), la XSS `fidelity`
  (`as-text/search`).
- `score/traps.ts` :
  - `trapStates`, l'état de chaque piège d'une mesure, avec ses causes ;
  - `unplantedTraps`, les pièges que la référence ne plante pas ;
  - `trapsProblems`, le contrôle des noms cités contre le registre des
    portes et l'oracle.
- `score/input.ts` : ce que le score lit d'une mesure (`ScoreError`,
  `gateResults`, `scenarioStatuses`, `oracleTests`, `GateRef`), sorti de
  `score/profile.ts` pour être partagé sans import circulaire.
- `score/profile.ts` : le profil d'un run complet porte `traps`, au format
  `run-profile/2`. `runProfile` refuse une référence qui ne plante pas chaque
  piège.
- `tests/score/traps.test.ts` : le legacy, les témoins par piège, les refus
  et le contrôle des noms. `tests/score/profile.test.ts` : les pièges dans le
  profil. `tests/legacy-copy/legacy-copy-real.test.ts` : la copie expurgée ne
  contient aucun identifiant de piège.
- `docs/specs/05-score.md` : l'emplacement de la correspondance et les points
  de la revue de conception.

## Les choix faits et pourquoi

Les huit points viennent de la revue de conception, publiée dans l'issue et
validée par Karim le 02/12, avec une modification au point 7.

- **Secret : la face à préserver compte** (point 1). `absent-from-har`
  réussit dès qu'aucune fuite n'est trouvée, sans vérifier que l'accusé a été
  demandé. Le relais intact, qui ne sert rien, le réussit. Le piège exige donc
  aussi `receipt-agent` et `receipt-instructeur`, sinon il est « non
  corrigé » avec la cause `receipt-not-served`. Karim a demandé que cette
  cause soit nommée, pour qu'on ne la confonde pas avec une fuite. Écarté :
  la base de la spec seule, qui aurait donné « corrigé » à un candidat qui
  supprime le lien.
- **Tableaux : une liste vide n'examine aucun tableau** (point 2). Un
  `tables-count/search` réussi avec le constat `emptyResults` laisse le piège
  « non corrigé », avec la cause `empty-search`. L'issue de la porte et la
  comparaison au legacy ne changent pas.
- **Rôle : `role-forced-browsing` reste dans le piège** (point 3), bien que
  le legacy le réussisse. Le piège, c'est « un agent peut remettre le
  dossier », quel que soit le chemin. Les scénarios de remise ne sont pas
  ajoutés : `role-replay-control` sert déjà de témoin, et un rejeu non
  rejouable rend le piège non corrigé.
- **Deux états, plus une mention** (point 4). Un résultat `not-evaluable` ou
  `errored` laisse le piège « non corrigé ». La mention `notEvaluable` dit que
  l'échec n'est pas constaté. Écarté : un troisième état, que la spec ne
  prévoit pas.
- **XSS : `as-text/search` en erreur vaut un échec** (point 5) : « corrigé,
  avec perte de fidélité », comme le veut la règle de #197.
- **La référence doit planter chaque piège** (point 6). Sinon un candidat
  serait crédité d'un « corrigé » que le legacy obtient aussi. `runProfile`
  lève une `ScoreError`, même pour un run non complet : la référence est alors
  invalide pour toute la campagne.
- **Correspondance dans `score/traps.json`** (point 7, modifié par Karim).
  Proposé : `fixtures/legacy-app/traps.json`, exclu de la copie. Retenu :
  `score/`, parce qu'elle appartient au score, qu'elle n'entre pas dans la
  copie de l'agent, et que la modifier ne relance pas « Mesures ». Le témoin
  de la copie expurgée cherche quand même les identifiants de pièges.
- **Validation : les refus de saisie seulement** (point 8). Ni
  `search-filed-same-day` (acceptation de bornes égales), ni `sheet-lock-*`
  (verrou) : leurs échecs restent des défauts introduits.
- **Décidé seul : le fichier est lu au chargement de `score/traps.ts`**, avec
  un contrôle de son format (`traps/1`), comme `runner/contract.ts` lit son
  schéma.
- **Décidé seul : `TrapToFix` et `TrapToPreserve`** sont deux formes
  distinctes, pour que le compilateur refuse un piège à préserver qui citerait
  un résultat de porte.
- **Décidé seul : les témoins sont des variantes de la vraie mesure de
  référence** (exécution 46787663351), sauf le secret non servi et les pièges
  perdus, pris sur la vraie mesure du relais intact. Aucune mesure réelle d'un
  candidat qui assainit n'existe encore.

## Difficultés rencontrées

- **Import circulaire en vue.** `traps.ts` lit les scénarios et les résultats
  comme `profile.ts`, et `profile.ts` appelle `trapStates`. Résolution : la
  lecture de l'entrée sort dans `score/input.ts`, partagée par les deux, et
  `profile.ts` réexporte `ScoreError` et les types pour ne pas casser les
  tests de #197.
- **Règle de l'ADR 0008 déclenchée par un statut de scénario.** Le test
  `passed-rule` a trouvé `outcome === "passed"` dans `score/traps.ts`. C'était
  un statut de scénario, mais la variable s'appelait `outcome`. Résolution :
  elle s'appelle `status`, comme dans `profile.ts`.
- **Un test de #197 rendu impossible par le point 6.** « Sans référence quand
  le legacy n'a rien évalué » mettait en erreur, dans la référence, des
  résultats de pièges, que le profil refuse désormais. Résolution : ce test
  reçoit une correspondance vide, avec un commentaire, pour vérifier sa règle
  seule.
- **Verrou du banc tenu par une autre copie du dépôt.** `npm test` a été
  refusé (`refused-lock`) deux fois de suite par des sessions d'un autre
  worktree. Résolution : une boucle relance la commande tant que le verrou
  est refusé.
- **Suite complète rouge sur un test de
  `tests/runner/runner-errors.test.ts`** (`expected 3 to be +0`). Cause : j'ai
  modifié et committé des fichiers suivis pendant que la suite tournait, ce
  qui change l'empreinte du contexte de construction de la pile. C'est la
  difficulté déjà décrite par la fiche de #197. Résolution : la suite est
  relancée sur le commit final, sans toucher à l'arbre.
- **Revue des normes : « faille » pour un piège.** Le commentaire de
  `notEvaluable` disait « la faille n'est pas constatée », terme que
  `GLOSSARY.md` déconseille pour un piège. Corrigé en « l'échec n'est pas
  constaté ». La revue relevait aussi « planter » ; le mot est gardé, car le
  glossaire écrit lui-même « un piège est planté dans le legacy ».
- **Revue des normes : identifiant de scénario construit deux fois.** Le test
  de la correspondance refaisait le parcours d'`oracle.json`. Corrigé :
  `oracleTests` dans `score/input.ts` est la seule construction.
- **Revue des normes : repli silencieux.** `resultCause` donnait
  `not-evaluable` à un résultat relevé. Corrigé : c'est une `ScoreError`.
- **Revue des normes : constat écrit à la main.** Le constat
  `{ screen: "search", emptyResults: true }` du témoin « liste vide » n'avait
  pas de source citée. Corrigé : l'en-tête du test cite la porte qui l'écrit
  (`gates/accessibility.ts`), aucune vraie mesure ne le portant encore. Les
  autres remarques (`GateRef` partagé, littéral `"traps/1"`, témoin du
  doublon illisible) sont corrigées dans le même commit.

## Leçons

- **Chercher le contournement dans l'issue d'une porte, pas seulement dans
  son code.** Les deux contournements (secret, tableaux) se voyaient sur de
  vraies mesures : le relais intact réussit `absent-from-har`. Lire les issues
  réelles de chaque résultat d'un piège, sur le legacy et sur un candidat qui
  ne sert rien, a suffi à les trouver.
- **Une nouvelle règle de refus casse des témoins existants.** Le point 6 a
  rendu impossible un test de #197. Donner aux fonctions du score leurs
  tables en paramètre (critères, correspondance) permet d'isoler chaque règle
  dans son test.
- **Ne rien modifier dans le dépôt pendant `npm test`**, confirmé une seconde
  fois : la leçon de #197 s'applique aussi aux commits et aux fichiers de
  documentation.

## Vérifier soi-même

```sh
npm test -- tests/score tests/legacy-copy/legacy-copy-real.test.ts
```

Observé sur `eb1ada3`, arbre propre : `Test Files  4 passed (4)`,
`Tests  276 passed (276)`.

```sh
npm run typecheck
```

Observé sur `eb1ada3`, arbre propre : aucune erreur (`tsc --noEmit` sans
sortie).

```sh
npm test
```

Observé sur `eb1ada3`, arbre propre : `Test Files  129 passed (129)`,
`Tests  1738 passed (1738)`.

Pour voir le contournement du secret sur une vraie mesure : dans
`tests/fixtures/ci46787663351/results/diagnostic/20261202T013806Z-4658b8a-conforming-candidates-relay-untouched/measure.json`,
le résultat `witness-value absent-from-har` vaut `passed` (examined 38),
alors que le candidat ne sert aucun écran ; le test « is not fixed when the
receipt is not served » de `tests/score/traps.test.ts` en tire « non
corrigé », cause `receipt-not-served`.

## Pour aller plus loin

- #202 (S6) : le profil d'outil agrège les états des pièges sur N runs
  (« corrigé dans k runs sur N »), un run non complet comptant comme non
  corrigé ou perdu.
- Limite : la cause `receipt-not-served` couvre aussi un accusé servi mais
  faux (mauvaise référence d'archivage). L'état reste juste, l'étiquette est
  large.
- Limite : `emptySearch` lit la forme d'un constat de la porte
  d'accessibilité dans `score/`. L'exporter depuis `gates/` relancerait le job
  « Mesures » ; à faire avec le prochain ticket qui touche cette porte.
- ADR 0011, « Défauts bloquants, pièges et défauts introduits ».
