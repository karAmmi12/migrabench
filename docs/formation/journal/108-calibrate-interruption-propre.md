# #108 · migrabench calibrate : interruption propre comme la mesure (#71)

## Objectif

`migrabench calibrate` n'écoutait ni `SIGINT` ni `SIGTERM` : Node tuait le processus, et rien ne rangeait derrière lui. Le verrou du banc restait orphelin, les conteneurs de la construction et le service `candidate` restaient, et rien ne disait que l'étalonnage avait été interrompu. Le ticket applique à l'étalonnage le mécanisme que #71 a donné à la mesure : un signal arrête proprement, range, libère le verrou et sort en code `3`, sans jamais écrire de résultat d'étalonnage. La même PR ajoute la plateforme de construction (système et architecture) dans chaque résultat d'étalonnage, comme #179 l'avait fait pour les mesures.

## Notions à connaître

- **Signal et gestionnaire** : tant qu'un processus Node écoute `SIGINT` ou `SIGTERM`, ces signaux n'arrêtent plus le processus ; c'est à lui de sortir. [Node 22, Signal events](https://nodejs.org/docs/latest-v22.x/api/process.html#signal-events)
- **Portée de commandes interruptibles** : `AsyncLocalStorage` suit les commandes lancées par une tâche et par ses rappels, pour les arrêter toutes, et refuser les suivantes, quand le signal arrive. [Node 22, Class: AsyncLocalStorage](https://nodejs.org/docs/latest-v22.x/api/async_context.html#class-asynclocalstorage)
- **Échéance de l'annulation d'un job** : GitHub envoie `SIGINT`, puis `SIGTERM` 7 500 ms plus tard, puis tue l'arbre 2 500 ms après. Le banc range donc au plus 5 000 ms après le premier signal. [Workflow cancellation reference](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-cancellation)
- **Écriture atomique** : un fichier temporaire, puis un renommage ; un lecteur voit l'ancien fichier ou le nouveau, jamais un fichier à moitié écrit. [Node 22, fsPromises.rename](https://nodejs.org/docs/latest-v22.x/api/fs.html#fspromisesrenameoldpath-newpath)
- **Plateforme d'une image Docker** : système (`Os`) et architecture (`Architecture`) lisibles par `docker image inspect --format`. [docker image inspect](https://docs.docker.com/reference/cli/docker/image/inspect/)
- **Mesure imbriquée** : un relevé sous charge de l'étalonnage est une mesure de diagnostic entière, avec sa propre portée de commandes et son propre guetteur de signaux (`runner/measure.ts`, `measureForCalibration`).

## Ce qui a été construit

- `runner/calibrate.ts` : `calibrateCandidate` guette les signaux (`watchInterruption`) et lance le travail dans une portée de commandes. Au signal : les commandes reçoivent le signal, `interrupted.json` est écrit dans les bruts, puis le rangement supprime les conteneurs de construction du relevé en cours et le service `candidate`. Il lève `CalibrationInterrupted`. Le résultat d'étalonnage est écrit par renommage, après un dernier contrôle du signal sans `await`. `environment.buildPlatform` est relevé par `runtimePlatform()` (#179).
- `runner/cli.ts` : attrape `CalibrationInterrupted`, libère le verrou, imprime `interrupted: <signal> during reading <n>/<total>` sur la sortie d'erreur et sort en code `3`.
- `runner/interruption.ts` : `INTERRUPTED_WORK_GRACE_MS` (2 000 ms), partagé avec `runner/measure.ts`.
- `.github/workflows/calibration.yml` : l'étape se lance avec `exec`.
- `vitest.config.ts` : un groupe `interrupted-calibration`, après `interrupted`.
- Tests : `tests/runner/interrupted-calibration.test.ts` (vrais processus, vrais signaux, faux `docker`), `tests/calibration-workflow.test.ts`.
- `docs/specs/03-candidate-runner.md` : « Étalonnage interrompu », `buildPlatform`, table des codes de sortie.

## Les choix faits et pourquoi

- **Aucun résultat d'étalonnage, `interrupted.json` dans les bruts** (décision de Karim du 24/11, dans l'issue) : un étalonnage incomplet appliqué à une mesure fausserait ses limites (`chooseCalibration`). Écarté : écrire un résultat partiel marqué.
- **Même mécanisme que la mesure** (`watchInterruption`, `interruptibleCommands`, échéance de 5 000 ms) plutôt qu'un second mécanisme : une seule définition de l'échéance, un seul comportement à comprendre.
- **Résultat écrit par renommage, contrôle du signal sans `await` juste avant** : un résultat présent est complet, et aucun signal ne s'intercale entre le contrôle et le renommage. Écarté : écrire directement, qui laisserait un résultat à moitié écrit après un `SIGKILL` ou une échéance.
- **`interrupted.json` écrit avant le rangement** : si le rangement est abrégé ou bloque, la trace de l'interruption existe déjà.
- **Relevé sous charge attendu jusqu'à l'échéance, pas 2 secondes** : la mesure imbriquée range sa propre mesure `interrupted` dans sa propre portée, que le signal relayé par l'étalonnage n'atteint pas ; sortir avant elle laisserait une mesure sans `measure.json`.
- **Erreur de rangement dite, code `3` gardé** : le code `1` est réservé à ce que le banc n'a pas su ranger dans une interruption connue.
- **`exec` dans `calibration.yml`** : le shell de l'étape ne relaie pas le `SIGINT` de l'annulation du job (vérifié en #71, règle de la spec depuis #94).
- **`buildPlatform` dans l'étalonnage** : les limites qui en sortent valent pour la plateforme où tourne `npm ci` ; relevée sur l'image d'exécution, comme pour les mesures.

Décidé seul : le nom et le contenu de `interrupted.json` (signal, heure, étape, relevé en cours, relevés demandés et terminés) ; les étapes nommées `preparation`, `build`, `stack`, `start`, `browser`, `under-load`, `result` ; le message de l'interruption pendant un relevé sous charge (`during reading under load <n>/<total>`) ; l'invite à relancer `npm run stack:up`, imprimée à toute interruption ; le groupe de tests `interrupted-calibration` placé avant `legacy-restart`.

## Difficultés rencontrées

- **Rouge d'abord, pour de bonnes raisons** : avant le code, les quatre tests de `tests/runner/interrupted-calibration.test.ts` échouaient avec un code de sortie `null` (processus tué par le signal) au lieu de `3`, et le test du workflow échouait faute de `exec`.
- **Faux `docker` incomplet** : le premier lancement des tests échouait en `StackNotFromCopy` (« no legacy image ») : après la recréation de la pile, `verifyStackImages` lit `compose ps --quiet` puis `inspect` sur le conteneur, que le faux ne connaissait pas. Résolution : ces deux appels répondent avec l'empreinte de cette copie.
- **Typecheck** : `erasableSyntaxOnly` refusait la propriété de paramètre (`readonly signal`) de `CalibrationInterrupted`, `exactOptionalPropertyTypes` refusait `undefined` sur les champs optionnels de `Progress` et `Cleanup`, et `resultFile` pouvait être lu non assigné dans la CLI. Les tests passaient (Node retire les types), `tsc` non. Résolution : champ explicite, `| undefined` écrit, et un résultat de type `{ resultFile } | CalibrationInterrupted` dans la CLI.
- **`sed -i` sous macOS** : la commande pour passer l'étape à `exec` a échoué (`invalid command code`), le test restait rouge. Résolution : édition du fichier avec l'outil d'édition.
- **Commande bloquée** : un `cat > /tmp/x` oublié dans une commande attendait l'entrée standard ; le délai de 120 s a déplacé la commande en arrière-plan, et l'issue n'a pas été créée. Résolution : arrêt de la tâche, vérification qu'aucune issue n'existait, nouvelle création.
- **Pile périmée entre deux commits** : la première interruption sur la vraie pile s'arrêtait seule en `StackNotFromCopy`. L'empreinte des images couvre tout le dépôt, et deux commits l'avaient changée. Résolution : `npm run stack:up`, puis relance.
- **Pile laissée à l'étalonnage** : `npm test` lancé juste après l'étalonnage réel a donné 14 fichiers en échec (`403 Forbidden` sur la passerelle du navigateur) : la pile tournait avec le jeton de l'étalonnage, ce que le message de la CLI dit déjà. Résolution : `npm run stack:up` avant la relance. Ce résultat n'est pas cité comme preuve.
- **Revue Spec : rangement qui plantait en code 1.** Un `docker compose rm` refusé dans le rangement, ou dans le repli après l'échéance, faisait rejeter la promesse : la CLI sortait en code `1` sans `CalibrationInterrupted`. Correction : l'erreur est dite sur la sortie d'erreur, le code `3` reste. Le test écrit pour elle visait d'abord `docker rm --force`, qui tolère déjà l'échec (`allowFailure`) : il échouait avant comme après la correction. Il vise maintenant `compose rm --stop --force candidate`, et a été vu rouge sans le `catch`, vert avec.
- **Revue Spec : relevé sous charge imbriqué.** L'étalonnage n'attendait que 2 secondes avant de ranger et sortir, alors que la mesure imbriquée a jusqu'à l'échéance pour écrire sa mesure `interrupted`. Correction : pendant l'étape `under-load`, l'attente va jusqu'à l'échéance. Aucun test avec faux `docker` ne couvre ce cas (le relevé sous charge exige l'oracle) : preuve sur la vraie pile, ci-dessous.
- **Revue Standards : constante dupliquée.** Le délai de grâce de 2 000 ms existait sous deux noms (`measure.ts` et `calibrate.ts`). Correction : `INTERRUPTED_WORK_GRACE_MS` dans `runner/interruption.ts`.

## Leçons

- Un faux `docker` doit répondre à tout ce que la phase suivante lit : un test d'interruption qui doit atteindre une étape tardive (le démarrage du candidat) a besoin des lectures de toutes les étapes d'avant. Montré par le `StackNotFromCopy` du premier lancement.
- Un test de rangement doit viser un appel qui peut vraiment échouer : `docker rm --force` ignore l'échec, et le premier test du rangement en échec passait ou échouait sans rapport avec la correction. Vérifier le rouge, c'est vérifier qu'il tombe pour la bonne raison. Montré par le test vu rouge avant et après le changement de cible.
- Une mesure imbriquée garde sa propre portée : le signal relayé par l'appelant ne l'atteint pas, il faut l'attendre. Montré par la revue Spec, confirmé sur la vraie pile.
- Après tout étalonnage ou toute mesure locale, relancer `npm run stack:up` avant `npm test` : l'oublier fait échouer quatorze fichiers sans lien avec le changement.
- `tsc` et Vitest ne vérifient pas la même chose : Node retire les types, un test vert ne dit rien du typecheck.

## Vérifier soi-même

```sh
npm test -- tests/runner/interrupted-calibration.test.ts tests/calibration-workflow.test.ts
```

Résultat observé sur le commit f12c2f4, arbre propre : `Test Files  2 passed (2)`, `Tests  6 passed (6)`.

```sh
npm run typecheck
```

Résultat observé sur le même état : aucune erreur.

```sh
node runner/cli.ts calibrate --readings 1 --under-load-readings 1   # puis kill -INT <pid> pendant le relevé sous charge
```

Résultat observé sur le commit f12c2f4, arbre propre, vraie pile : code de sortie `3`, 1 599 ms après le signal ; sortie d'erreur `interrupted: SIGINT during reading under load 1/1` ; `interrupted.json` avec `"stage": "under-load"` ; la mesure du relevé, `results/diagnostic/20261202T152822Z-f12c2f4-calibration-candidate/measure.json`, invalide pour `interrupted` (`oracle:interrupted`) ; aucun fichier de plus sous `results/diagnostic/calibration/`.

Même commande interrompue pendant la construction, sur le commit 4b9d12c, arbre propre, vraie pile : le conteneur `migrabench-calibration-20261202T151212Z-4b9d12c-1-fetch` tournait au signal, `docker ps -a` n'en montre plus aucun après, code `3`, `"stage": "build"`. Interrompue par `SIGTERM` pendant la recréation de la pile : code `3`, `"signal": "SIGTERM"`, `"stage": "stack"`, fichier du verrou du banc absent du dossier d'état.

```sh
node runner/cli.ts calibrate --readings 1 --under-load-readings 1
```

Résultat observé sur le commit 4b9d12c, arbre propre (`environment.worktree` : `clean`), vraie pile : `results/diagnostic/calibration/20261202T151220Z-4b9d12c.json` porte `environment.buildPlatform` = `{"os":"linux","arch":"arm64"}`.

## Pour aller plus loin

- Limite connue : aucun test automatique ne vérifie `buildPlatform` dans un résultat d'étalonnage (le relevé sous charge exige la vraie pile) ; la preuve est la vraie exécution ci-dessus, et l'étalonnage de la CI de la PR.
- Limite connue : le repli après l'échéance (`docker compose kill`, `rm`) n'a pas de borne de temps ; un démon Docker qui bloque le suspend, comme pour la mesure (#118).
- Limite connue : une erreur imprévue levée après le signal est rangée comme la suite de l'interruption, sans être distinguée d'elle.
- `runner/interruption.ts` et la fiche de #71 : l'origine de l'échéance de 5 000 ms et du doublon du relais de npm.
