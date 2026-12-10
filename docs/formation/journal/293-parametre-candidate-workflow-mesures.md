# #293 · Phase D · paramètre candidate du workflow Mesures

## Objectif

En `workflow_dispatch` sur `main`, le workflow « Mesures » ne mesurait en
compté que le candidat de référence. Les dix runs de la phase C n'avaient donc
aucun chemin vers une mesure comptée, alors que le contrôle de provenance
(#97) exige une exécution de CI dont le job `measures` a réussi. Le ticket
ajoute une entrée `candidate` au workflow, validée strictement et jamais
interpolée dans un shell. Il ajoute aussi le lanceur des quinze mesures de la
phase D, dont le journal relève l'heure de démarrage réelle de chaque
exécution.

## Notions à connaître

- **Entrées d'un `workflow_dispatch`** : un workflow lancé à la main reçoit
  des valeurs typées, lues dans le contexte `inputs` (et aussi dans
  `github.event.inputs`). Une entrée non obligatoire prend sa valeur
  `default`. [Documentation GitHub, « Workflow syntax »,
  `on.workflow_dispatch.inputs`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_dispatchinputs).
- **Injection de script** : une expression `${{ … }}` est remplacée par sa
  valeur *avant* que le shell lise le script d'une étape `run`. Une valeur
  qui contient `"; commande` devient du code. La parade recommandée est une
  variable d'environnement intermédiaire : le shell lit alors une variable,
  pas du texte collé dans le script.
  [Documentation GitHub, « Script injections »](https://docs.github.com/en/actions/concepts/security/script-injections)
  et [« Secure use reference »](https://docs.github.com/en/actions/reference/security/secure-use),
  section « Use an intermediate environment variable ».
- **Jobs d'une exécution dans l'API** : chaque job a un `created_at` et un
  `started_at`. L'écart entre les deux est le temps passé en file, par
  exemple quand la limite de jobs simultanés du compte est atteinte (40 pour
  un plan Pro). [Documentation GitHub, « REST API endpoints for workflow
  jobs »](https://docs.github.com/en/rest/actions/workflow-jobs) et
  [« Actions limits »](https://docs.github.com/en/actions/reference/limits).
  La documentation donne le schéma (`started_at` obligatoire), pas le sens de
  ce champ pour un job encore en file : le banc ne le lit donc qu'une fois le
  job parti (`in_progress` ou `completed`).
- **Liens symboliques** : `lstat` décrit le lien lui-même, alors que `stat`
  suit le lien jusqu'à sa cible. Pour refuser un lien, il faut `lstat`.
  [Documentation de Node, `fs.lstatSync`](https://nodejs.org/api/fs.html#fslstatsyncpath-options).

## Ce qui a été construit

- `.github/workflows/measures.yml` : l'entrée `candidate` (chaîne,
  facultative, vide par défaut). Le job `changes` la valide dans une étape
  « Candidat demandé », avant qu'aucun groupe ne démarre. Le groupe
  `reference` la reçoit dans son étape « Candidat de référence, ou candidat
  demandé ». Dans les deux cas, elle passe par la seule variable
  `MB_CANDIDATE`. La matrice, les actions épinglées et les permissions ne
  changent pas.
- `scripts/candidate-input.ts` : la validation. Une valeur vide désigne la
  référence. Sinon, la valeur doit avoir exactement la forme
  `candidates/<configuration>/run-NN/candidate`, avec une configuration
  versionnée sous `results/configurations/` et ce run dans ses `runs`.
  Chaque dossier du chemin doit exister sans être un lien symbolique.
  `scripts/check-candidate-input.ts` est l'étape du job `changes`.
- `scripts/measure-cases.ts` : `measuredCase`, qui remplace
  `reference-counted` par `run-counted` (et `reference` par `run`) quand
  l'entrée est renseignée. `runProblems` contrôle la mesure d'un run sans
  verdict attendu : elle est terminée (pas invalide), elle a un verdict et
  ses sept phases, son sel est tiré, et elle est comptée quand elle doit
  l'être.
- `scripts/run-measure-case.ts` : relit et revalide `MB_CANDIDATE`, puis
  mesure le run à la place du candidat de référence.
- `scripts/phase-d-launches.ts` (pur) et `scripts/launch-phase-d.ts` (le
  lanceur). `launch` fait les quinze lancements dans l'ordre du kit, espacés
  de 65 s, et s'arrête net si une exécution n'est pas sur le commit du banc.
  `starts` remplit après coup, pour chaque tentative, la création et le
  démarrage réel du job `measures / reference`.
- Après la revue de Gemini, le lanceur a quatre commandes : `plan` (à
  blanc), `launch`, `resume` (reprise après une coupure) et `starts`.
  `resumePoint`, `attemptStart` et `launchStarts` sont des fonctions pures.
  Chaque appel à `gh` et à `git` a un délai, et seules les lectures se
  réessaient.
- `tests/launch-phase-d.test.ts` exécute le vrai lanceur avec un faux `gh` et
  un faux `git` placés en tête du PATH (`tests/support/fake-cli.mjs`). Ils
  rejouent un état scénarisé : pannes, appels sans réponse, coupure du
  lanceur juste après un lancement.
- `.github/workflows/measures.yml` : le groupe `reference` a un délai de
  100 min, pour que les délais internes d'une mesure tombent toujours avant.
  La borne d'attente de la CI dans `CLAUDE.md` passe à 120 min.
- `scripts/ci-scope.ts` : les deux nouveaux scripts du job sont ajoutés aux
  chemins des mesures.
- `scripts/measure-durations.ts` : `readEndedTimings` relit les jobs, au plus
  6 fois à 10 s d'intervalle, tant qu'un job de mesures n'a pas d'heure de
  fin. `scripts/write-measure-durations.ts`, le job d'agrégat `measures`,
  l'utilise.
- `docs/campagne-entreprise.md` : les commandes de lancement de la phase D.
- Tests : `tests/candidate-input.test.ts`, `tests/run-measure.test.ts`,
  `tests/measures-workflow.test.ts` et `tests/phase-d-launches.test.ts`.
  `tests/phase-d-launches.test.ts` lit deux réponses réelles de l'API
  (exécution 47002499541), enregistrées sous `tests/fixtures/github-api/`.

## Les choix faits et pourquoi

- **Validation dans le job `changes`, puis à nouveau avant la mesure**,
  plutôt que dans le seul groupe `reference`. L'issue demande un refus
  « avant toute mesure ». Les cinq autres groupes ne lisent pas l'entrée et
  mesureraient quand même. Comme tous les groupes dépendent de `changes`, une
  entrée refusée n'en lance aucun.
- **Forme exacte par expression régulière, avant toute lecture de
  l'arbre**, plutôt que normaliser le chemin puis le comparer. La forme
  exclut d'un coup `..`, les chemins absolus, les barres en trop et tout
  métacaractère du shell. Il n'y a rien à normaliser, donc aucune
  normalisation à contourner.
- **Seule la valeur vide désigne la référence.** Le chemin
  `fixtures/reference-candidate` est refusé. Accepter les deux donnerait deux
  façons d'écrire le même lancement. Le kit et #239 lancent la référence sans
  entrée.
- **Toute catégorie de verdict est acceptée pour un run, sauf `invalid`.**
  `contract-failure`, `candidate-failure` et `stack-down-while-candidate`
  sont des résultats du candidat. `invalid` (code 3) est une panne du banc
  qui ne donne aucun résultat : le job échoue, et la relance se décide selon
  la décision 5 de #239.
- **Hors de `main`, le run est mesuré en diagnostic** (cas `run`) plutôt que
  refusé. Le chemin se prouve ainsi sur une branche avant la phase D. Sinon,
  il ne s'exécuterait pour la première fois qu'au premier lancement compté.
- **Le démarrage réel est celui du job `measures / reference`**, pas le
  premier job de l'exécution. `changes` démarre tout de suite, puis ce sont
  les groupes qui attendent la file. Le groupe `reference` est celui qui
  mesure le candidat.
- **`starts` est une commande séparée, lancée après coup**, plutôt qu'un
  relevé fait au moment du lancement. 65 s après sa création, un job peut
  encore être en file. `starts` refuse sans rien écrire tant qu'un job n'est
  pas parti.
- **Délai de 100 min pour le groupe `reference`**, plutôt que 15. Le test
  calcule la borne des délais internes qui donnent un verdict au candidat.
  La construction et la disponibilité prennent le plafond de sécurité, ou un
  étalonnage s'il est plus long. Les 38 scénarios comptent chacun 30 s de
  test et 30 s de démontage, en série. S'y ajoutent la phase des portes
  (30 min), les journaux de fermeture, et la partie du job hors mesure
  (403 s relevées). Total : 95,7 min. Les délais du démon Docker n'y entrent
  pas : leur expiration donne déjà `invalid`.
- **Un job a démarré s'il a un `runner_id`**, et non s'il a un `started_at`.
  Les réponses réelles montrent un `started_at` sur des jobs `skipped` ou
  annulés avant de démarrer.
- **Le journal s'écrit hors du dépôt.** Dans le dépôt, il salirait l'arbre
  que `resume` exige propre.
- **L'entrée « en cours » s'écrit avant le lancement**, et `resume` la résout
  par la seule exécution créée après son heure, à 60 s près. Une coupure ne
  perd ainsi aucun lancement, et ne peut pas en doubler un.
- **Attentes réglables par l'environnement, pour les tests seulement.**
  L'espacement appliqué s'écrit dans le journal (`spacingMs`), où un réglage
  autre que 65 s se voit.
- **Le lanceur est versionné dans `scripts/`** plutôt qu'écrit dans le
  dossier temporaire d'une session. C'est Karim qui le lance (décision 3 de
  #239), et son journal est versionné avec le fichier de campagne
  (décision 7). Il doit donc être relu et testé.

## Difficultés rencontrées

- Un test du workflow exigeait que le job `measure-group` ne contienne
  nulle part `inputs`. Il a échoué, puisque l'étape de mesure contient
  légitimement `MB_CANDIDATE: ${{ inputs.candidate }}`. Le test vise
  maintenant l'en-tête du job (condition, matrice) et le job `measures`, et un
  autre test vérifie la forme de chaque ligne `inputs.` de tous les
  workflows.
- `tsc` a refusé `measuredCase(...).expected` dans le test : le type est une
  union, et seul un de ses membres a `expected`. Le test passe maintenant par
  `"expected" in …`. Il compare l'identité de l'objet (`toBe`), et non une
  égalité profonde : le cas inchangé est bien le même objet.
- La fixture `measures-dispatch-run-47002499541.json` était enregistrée mais
  lue par aucun test. Elle sert maintenant au test de `runAttempts` (test
  rouge d'abord), que `starts` utilise pour connaître les tentatives.
- Le commentaire posté dans #239 disait que chaque groupe des cinq
  exécutions du 03/12 avait démarré « 2 à 3 s » après sa création, alors que
  seules deux exécutions avaient été lues. La relecture des cinq a donné 1 à
  3 s, et le commentaire a été corrigé.
- La lecture de la documentation de l'API par un sous-agent a été refusée :
  la consigne du ticket exclut les sous-agents. La page a été lue
  directement, par la version Markdown de docs.github.com.

- **Revue de Gemini (3a339d8), délai du groupe `reference`** : 15 min, alors
  qu'un candidat qui échoue ses scénarios passe environ 15 min dans l'oracle
  et les portes (étalonnage `20261202T032221Z-5e25353-ci46801879667.1-1` :
  557 823 ms et 356 602 ms). Le job aurait coupé la mesure par SIGINT, et un
  échec légitime serait devenu `invalid`. Corrigé à 100 min, avec un test
  qui garantit l'ordre des délais.
- **Revue de Gemini, reprise** : une coupure entre le lancement et
  l'écriture du journal perdait l'exécution, et `launch` refusait un journal
  existant. Corrigé par l'entrée « en cours » et la commande `resume`.
- **Revue de Gemini, erreurs réseau** : une lecture en échec arrêtait tout
  avec une pile d'appels, et aucun appel à `gh` n'avait de délai. Corrigé :
  lectures réessayées, lancement jamais réessayé, délai sur chaque appel,
  arrêt propre avec la commande de reprise.
- **Revue de Gemini, prérequis** : l'arbre propre n'était pas vérifié, ni le
  dossier du journal. Une exécution lancée sur une branche passait pour un
  lancement de `main`, et seuls les états `queued` et `in_progress`
  bloquaient le départ. Corrigé : `waiting`, `pending` et `requested`
  bloquent aussi.
- **Revue de Gemini, `starts`** : un job `skipped`, ou annulé avant de
  démarrer, comptait comme démarré. Une tentative arrêtée dans `changes`
  bloquait tout, et une page incomplète de jobs passait. Corrigé par la
  règle du `runner_id`, et par `total_count`.
- **Revue de Gemini, mode à blanc** : rien ne permettait de vérifier les
  prérequis sans lancer. Corrigé par `plan`.
- **Revue de Gemini, `runProblems`** : une catégorie inconnue, un
  `oracle.json` absent alors que l'oracle avait tourné, ou la mesure d'un
  autre candidat passaient. Corrigé : liste fermée des catégories,
  `oracle.json` exigé, et `candidate.path` vérifié sur une vraie mesure de
  run copiée (exécution 48571306916).
- **Revue de Gemini, tests du lanceur** : seules ses fonctions pures étaient
  testées. Corrigé par la suite au faux `gh`.
- Le premier test rouge de cette suite a bloqué : l'ancien lanceur attendait
  65 s réelles entre deux lancements, et `spawnSync` n'avait pas de délai.
  L'exécution a été arrêtée, puis chaque appel du lanceur a été borné à 20 s
  dans la suite. Aucun lancement réel n'est parti : le faux `gh` était en
  tête du PATH, ce que `gh run list` a confirmé.
- Le faux `gh` tronquait ses longues réponses. `process.exit` sort avant que
  `stdout.write` ait vidé un tube, et le lanceur recevait un JSON coupé.
  Corrigé par `writeSync`.
- Le test rouge « journal dans le dépôt » a fait écrire un `journal.json` à la
  racine du dépôt par l'ancien code. Ce fichier factice a été supprimé, et le
  test passe maintenant par `.probes/`, ignoré par Git, avec un nettoyage
  systématique.

- Après la revue, la CI de la PR (exécution 48598397416, tentative 1) a fait
  échouer le job d'agrégat `measures`, alors que ses six groupes étaient
  verts : `The measure job measures / auth has not ended`. L'API avait rendu
  ce job sans `completed_at` à 17:16:25, alors qu'il était fini depuis
  17:12:44 ; relue ensuite, elle donnait l'heure. Seul ce job a été relancé,
  et il est passé à la tentative 2. À la demande de Karim, le script relit
  maintenant l'API, au plus 6 fois à 10 s d'intervalle, avant d'échouer en
  nommant le job. Le test part de la vraie réponse relue, avec l'heure de fin
  retirée : la réponse incohérente elle-même n'avait pas été enregistrée.
- Relecture de Gemini sur 3bd0b69, bloquant 1 : `resume` était cassé au
  rang 1. `launch` lisait la dernière exécution de `main` sans l'écrire.
  Si le lancement du rang 1 échouait, la reprise refusait toutes les
  anciennes exécutions de `main` une fois l'entrée retirée (47002499541 :
  « not in the journal »). Ou bien elle prenait pour le rang 1 une
  exécution créée dans les 60 s avant `launch`, et sautait la référence 1.
  Les deux cas sont reproduits avec le faux gh. Correction : le journal
  (format 3) garde `beforeRunId`, écrit avant tout lancement ; `resume` ne
  regarde que les exécutions plus récentes que `beforeRunId` et que celles
  du journal. La procédure de reprise décrit le cas du rang 1.
- Relecture de Gemini sur 3bd0b69, à corriger 4 : `runProblems` acceptait
  une mesure `completed` dont l'oracle n'avait pas tourné, ou sans
  oracle.json ; une raison vide ; une mesure comptée sans
  `environment.ciRun`, que `counted-provenance.ts` refuse ensuite. Les trois
  sont refusés. Le contrôle de `ciRun` est celui de `counted-provenance.ts`,
  importé, et ce fichier entre dans le périmètre du job des mesures.
- Relecture de Gemini sur 3bd0b69, à corriger 5 : `measure-durations.ts`
  ne relisait pas un job sans conclusion, et un `completed_at` absent (pas
  `null`) passait le contrôle et donnait une durée `NaN`. Les deux champs
  sont lus comme manquants dès qu'ils ne sont pas des chaînes ; une
  conclusion manquante se relit comme une heure de fin manquante.

## Leçons

- Un test qui interdit un mot dans tout un bloc YAML est trop large dès que
  le mot a un usage légitime. Il vaut mieux contrôler la forme exacte de
  chaque occurrence. On le voit au premier test du job `measure-group`.
- Un chiffre sur un ensemble (« les cinq exécutions ») se relève sur tout
  l'ensemble avant d'être écrit, même quand deux éléments semblent
  suffire : l'écart 1 s / 2 s ne venait que des trois exécutions non lues.
- La documentation de l'API donne le schéma d'un champ, pas toujours son
  sens. `started_at` est « obligatoire » même pour un job en file : le banc
  ne le lit qu'une fois le job parti.

- Un délai de job se vérifie contre la somme des délais internes, pas
  contre la durée observée. Toutes les durées relevées (658 s au plus)
  venaient de candidats qui réussissent vite, alors qu'un candidat lent
  aurait été coupé.
- Un script qui sera lancé pour la première fois le jour de la mesure se
  teste de bout en bout, avec de faux outils dans le PATH. Les fonctions
  pures n'auraient montré ni la coupure entre lancement et journal, ni la
  réponse tronquée.
- Un faux exécutable doit écrire sa sortie de façon synchrone avant de
  sortir. Sinon le test échoue pour une raison qui n'est pas celle qu'il
  vise.
- Un test rouge qui fait tourner l'ancien code peut écrire dans le dépôt. Il
  faut le diriger vers un endroit ignoré, et nettoyer.

- Une réponse de l'API n'est pas toujours cohérente avec l'état qu'elle
  décrit, même minutes après coup. Une lecture qui en déduit un échec se
  refait, bornée, avant de conclure. Et une réponse surprenante s'enregistre
  au moment où elle est vue : relue plus tard, elle a changé.
- Une reprise se raisonne aussi sur l'état d'avant le premier pas. Tout
  ce que le premier lancement suppose (ici, la dernière exécution connue)
  s'écrit dans le journal avant lui, sinon une coupure au rang 1 le perd.
- Un contrôle « sans verdict attendu » garde les invariants que tout
  résultat doit tenir : ce qu'une catégorie implique, et ce que le contrôle
  suivant de la chaîne exigera. Sinon l'échec arrive plus tard, loin de sa
  cause.
- Un champ lu sur une réponse JSON se teste absent autant que `null` : un
  `=== null` laisse passer `undefined`, qui devient `NaN` plus loin.

## Vérifier soi-même

```sh
npx vitest run tests/candidate-input.test.ts tests/run-measure.test.ts tests/measures-workflow.test.ts tests/phase-d-launches.test.ts
```

Observé au commit `463029f`, arbre propre : `Test Files  4 passed (4)`,
`Tests  46 passed (46)`.

```sh
MB_CANDIDATE='candidates/claude-code-without-framing/run-01/candidate' node scripts/check-candidate-input.ts
MB_CANDIDATE='candidates/claude-code-without-framing/run-06/candidate' node scripts/check-candidate-input.ts
MB_CANDIDATE='../etc/passwd' node scripts/check-candidate-input.ts
```

Observé au même commit :

```
Candidate of claude-code-without-framing run-01: candidates/claude-code-without-framing/run-01/candidate
::error::candidates/claude-code-without-framing/run-06 is not in the runs of results/configurations/claude-code-without-framing.json
::error::The candidate must be empty (the reference) or exactly candidates/<configuration>/run-NN/candidate: "../etc/passwd"
```

Codes de sortie : 0, 1, 1.

```sh
grep -n "inputs\." .github/workflows/*.yml
```

Observé au même commit : deux lignes seulement, toutes deux
`MB_CANDIDATE: ${{ inputs.candidate }}` (lignes 91 et 258 de
`measures.yml`).

```sh
npx vitest run tests/launch-phase-d.test.ts tests/phase-d-launches.test.ts tests/run-measure.test.ts tests/measures-workflow.test.ts
node scripts/launch-phase-d.ts
```

Observé au commit `3c23f96`, arbre propre : `Test Files  4 passed (4)`,
`Tests  77 passed (77)` ; puis, sans argument, le lanceur rappelle ses
commandes (code 1) :

```
Usage: node scripts/launch-phase-d.ts plan <benchCommit> | launch <benchCommit> <journal.json> | resume <journal.json> | starts <journal.json>
```

## Pour aller plus loin

- #239, phase D, étapes 3 et 4 : les quinze lancements avec
  `scripts/launch-phase-d.ts`, puis le journal versionné à côté du fichier de
  campagne.
- Limite : l'ordre des mesures n'est pas contrôlé par le score
  (`score/kit-campaign.ts` ne vérifie que la forme de `phaseD`). Le journal
  en est la seule trace.
- Limite : le sens de `started_at` pour un job resté en file n'a pas encore
  été observé ; `starts` ne le lit que si le job a un runner. Aucune exécution du dépôt n'a attendu : sur les cinq du 03/12,
  chaque groupe a démarré 1 à 3 s après sa création. La phase D le
  montrera.
