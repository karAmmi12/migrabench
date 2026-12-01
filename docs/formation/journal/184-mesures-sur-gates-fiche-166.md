# #184 · CI · Mesures se lance quand gates/ change, fiche #166 sur les mesures de 71d7dcf

## Objectif

Le job « Mesures » prouve les portes sur la vraie pile, mais la règle de
`scripts/ci-scope.ts` le sautait quand seul `gates/` changeait : il l'a été sur
#183. Le ticket ajoute `gates/` et ce que les portes importent hors de
`gates/` aux chemins qui déclenchent les mesures. Il corrige aussi la fiche de
#166, qui citait des mesures sur `ad7df2c`, un commit qui n'existe plus.

## Notions à connaître

- **Portée d'un job lourd** : `JOB_PATHS` dans `scripts/ci-scope.ts` liste, par
  job, les chemins dont une PR doit toucher au moins un pour que le job tourne.
  Un chemin qui finit par `/` désigne un dossier, les autres un fichier.
  Source de référence : `scripts/ci-scope.ts` (le code de la règle, sans
  documentation externe) et `PROTOCOL.md`.
- **Fermeture des imports** : l'ensemble des fichiers qu'un code importe, de
  proche en proche. Ici, les imports relatifs (statiques et dynamiques) des
  `.ts` de `gates/`, suivis dans les fichiers atteints. Source de référence : le test de
  `tests/ci-scope.test.ts` (aucune documentation externe).
- **Preuve sans commit cité** : une preuve cite l'état exact où elle a été
  obtenue (règle de preuve de `CLAUDE.md`). Un commit absent de l'historique ne
  peut plus être revérifié.

## Ce qui a été construit

- `scripts/ci-scope.ts` : `ci-scope.ts` et `write-ci-scope.ts` eux-mêmes, `gates/` et 21 fichiers hors de `gates/` (`oracle/`,
  `runner/`, `scripts/users.ts`, `shared/`) rejoignent les chemins de
  `measures`.
- `tests/ci-scope.test.ts` : sept nouveaux chemins dans le test paramétré, et un
  test qui relève les imports des portes et exige que chaque fichier hors de
  `gates/` déclenche `measures`.
- `docs/formation/journal/166-porte-role-regle-differentielle.md` : les mesures
  de `ad7df2c` sont remplacées par les quatre mesures de `71d7dcf`.

## Les choix faits et pourquoi

- **Fermeture transitive plutôt que les seuls imports directs** : un fichier
  importé par un fichier que les portes importent change aussi leurs verdicts.
  Option écartée : les imports directs seulement, qui laissent des trous.
- **Relevé par un test plutôt qu'une liste vérifiée à la main** : la liste de
  `JOB_PATHS` ne peut pas dériver sans que le test rougisse. Option écartée :
  des chemins en dur dans le test, qui dériveraient avec les imports.
- **Des fichiers précis plutôt que `runner/`, `oracle/` ou `shared/` en entier** :
  l'ensemble du dossier lancerait une quarantaine de minutes de mesures à chaque
  PR qui y touche (#163). Le commentaire de la règle garde cette raison.
- **Fiche de #166 : dire que les mesures sont locales** : le job « Mesures » de
  la CI de #183 a été sauté sur `71d7dcf` ; la fiche l'écrit au lieu de laisser
  croire à une preuve de CI.

## Difficultés rencontrées

- **Test rouge d'abord** : après l'ajout des tests, `npm test --
  tests/ci-scope.test.ts` donne 6 échecs, dont `oracle/browser.ts: expected
  false to be true`. Résolu en ajoutant les chemins.
- **Deux tests existants cassés** : ils prenaient `runner/verdict.ts` comme
  exemple de fichier hors de `measures`, or les portes l'importent. Cause :
  l'exemple était arbitraire. Résolu en prenant `runner/cli.ts`, que les portes
  n'importent pas.
- **`sed -i` refusé sur macOS** : `sed: undefined label` (syntaxe BSD).
  Résolu avec un script Python.
- **Verrou du banc pris** : `refused-lock: The bench lock is held by test` (un
  `npm test` d'une autre session). Résolu en attendant la fin du processus,
  puis en relançant.
- **Affirmation non mesurée et sources sans nature** : la première version de
  cette fiche écrivait que la CI de la PR serait la première à lancer ces
  mesures, et citait ses sources sans dire leur nature. La revue des normes l'a
  trouvé ; l'affirmation est retirée et la nature des sources précisée.
- **Le job « Mesures » sauté sur la PR même** : la PR ne touchait ni `gates/`
  ni un chemin de `measures` (`scripts/ci-scope.ts` n'y figurait pas), et
  `gh pr checks 186` donnait `measures skipping`. Cause : l'hypothèse du ticket
  (« la PR touche ci-scope, donc Mesures tourne ») était fausse. Résolu en
  ajoutant `scripts/ci-scope.ts` et `scripts/write-ci-scope.ts` aux chemins.
- **Test paramétré sans valeur** : les deux nouveaux cas passaient sans le
  correctif, car le fichier de base du test (`runner/verdict.ts`) déclenchait
  déjà `measures`. Résolu en prenant `runner/cli.ts` comme base ; les deux cas
  sont alors rouges.

## Leçons

- Un exemple « hors périmètre » dans un test doit être choisi pour ce qu'il ne
  touche pas, pas pris au hasard : il a cassé dès que le périmètre a grandi.
- Une règle de périmètre dérivée d'un graphe d'imports se teste sur le graphe,
  pas sur une liste copiée.
- Un test vert avant le correctif ne prouve rien : le contrôler en le voyant
  rouge, et vérifier le fichier de base de chaque cas.
- Une phrase sur ce que la CI fera n'est pas une mesure : elle s'écrit après
  l'exécution, dans la PR, ou pas du tout.
- Une fiche qui cite un commit doit pouvoir le revérifier : relever l'état
  (arbre propre, `benchCommit`) dans le fichier de la mesure.

## Vérifier soi-même

```sh
npm test -- tests/ci-scope.test.ts
```

Résultat observé : `Test Files 1 passed (1)`, `Tests 58 passed (58)`.

```sh
npm run typecheck
```

Résultat observé : `tsc --noEmit` sans sortie d'erreur.

```sh
grep -c ad7df2c docs/formation/journal/166-porte-role-regle-differentielle.md
```

Résultat observé : `0`.

## Pour aller plus loin

- **Limite** : la liste des imports est relevée sur les imports relatifs
  statiques et dynamiques ; un chemin construit à l'exécution lui échapperait.
- **Limite** : les mesures de `71d7dcf` citées dans la fiche de #166 ont été
  lancées à la main, la CI de #183 ayant sauté le job « Mesures ».
- **Limite** : le relevé ne suit pas les fichiers non `.ts` que les portes lisent
  à l'exécution (`fixtures/users.json`, les données de `fixtures/legacy-app/`) :
  les modifier seul ne lance pas `measures` (relevé par la revue de la spec).
- Ticket lié : #166 (porte de rôle), #183 (sa PR), #74 (job des mesures).
