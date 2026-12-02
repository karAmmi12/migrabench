# #100 · Étalonner le démarrage sous la charge de l'oracle

## Objectif

Le service `candidate` tournait avec les limites de mémoire et de CPU de sa
construction. C'était une limite provisoire de conception (#66) : l'étalonnage
ne relevait le démarrage que jusqu'à la disponibilité, bien en dessous de la
charge d'une mesure. Le ticket relève le pic de mémoire et de CPU du candidat
d'étalonnage pendant l'oracle **et** les portes, et en tire les limites du
démarrage. Ces limites décident si un candidat est tué ou freiné, donc son
verdict. Il ajoute aussi `candidateUsage` à `measure.json`, pour qu'un
candidat tué par sa limite se voie, au lieu de ressembler à une mauvaise
migration.

## Notions à connaître

- **`memory.peak` du cgroup v2** : la plus haute mémoire utilisée par le
  cgroup depuis sa création. Chaque conteneur a son propre cgroup, donc son
  propre pic : un candidat recréé par une porte repart de zéro.
  [Documentation du noyau, Control Group v2](https://docs.kernel.org/admin-guide/cgroup-v2.html).
- **`cpu.stat`** : `usage_usec` est le temps CPU cumulé de tous les
  processus du cgroup ; `nr_throttled` et `throttled_usec` comptent le
  freinage imposé par sa limite de CPU. Le banc les lit dans le conteneur ;
  leur forme est celle des relevés réels de l'exécution 45509307133
  (`tests/fixtures/ci45509307133/`).
  [Documentation du noyau, Control Group v2](https://docs.kernel.org/admin-guide/cgroup-v2.html).
- **Limites de Docker** : `--memory` borne la mémoire, et le noyau tue un
  processus du conteneur qui la dépasse. `--memory-swap` égal à `--memory`
  interdit l'échange. `--cpus` est un plafond (quota CFS), pas une
  réservation.
  [Docker, Resource constraints](https://docs.docker.com/engine/containers/resource_constraints/).
- **`docker inspect --format`** : rend un champ de l'état d'un conteneur par
  un gabarit Go. Le champ `.State.OOMKilled` n'est pas décrit sur la page de
  référence : sa lecture a été vérifiée sur une vraie exécution, le candidat
  `memory-hog` (trois conteneurs `true`).
  [Docker, docker inspect](https://docs.docker.com/reference/cli/docker/inspect/).

## Ce qui a été construit

- `runner/candidate-usage.ts` : fonctions pures sur les lectures du cgroup.
  Elles donnent le pic de mémoire, le pic de CPU sur une fenêtre d'une
  seconde, la mise à mort et le freinage d'un conteneur, puis ceux de la
  mesure.
- `runner/candidate-usage-probe.ts` : la sonde. Elle lit le cgroup du
  conteneur `candidate` chaque seconde par `docker exec … cat`, et relève
  `OOMKilled` à son arrêt. Elle est branchée dans `startCandidate` et
  `stopCandidate` (`runner/candidate-runtime.ts`).
- `runner/measure.ts`, `runner/measure-record.ts` : `measure.json` gagne
  `candidateUsage` (un conteneur par démarrage) et `gateTimings` (durée et
  délai de chaque porte, relevés par `runGates`). `measureForCalibration`
  mesure le candidat d'étalonnage sous le plafond de sécurité, sous le
  verrou que tient l'étalonnage.
- `runner/calibration.ts`, `runner/calibrate.ts` : l'étalonnage passe au
  format 2. Il garde les 5 relevés jusqu'à la disponibilité et ajoute 3
  relevés sous charge (`--under-load-readings`). Ses limites du démarrage
  valent max(pic × 2, limite de la construction), avec `startBound`.
- `runner/limits.ts` : les limites du démarrage viennent de l'étalonnage
  (`provisional: false`). Sous un résultat de format 1, elles reprennent
  celles de la construction.
- `fixtures/defective-candidates/memory-hog/`, `scripts/measure-cases.ts` :
  le témoin. Le candidat est disponible, puis tué par sa limite dès la
  première page de l'oracle. Le contrôle `candidateOomKilled` le vérifie.
- `tests/gates/gate-timeouts.test.ts` : les délais des portes et de la
  phase valent au moins 5 fois la durée relevée en CI sur le candidat de
  référence (fixture `tests/fixtures/ci46787663351/`).
- Workflows : celui de l'étalonnage passe les portes (base OSV, bruts des
  mesures, `timeout-minutes` 90) ; le groupe `defective` des mesures a
  30 minutes. `CLAUDE.md` borne l'attente de la CI à 100 minutes.
- Documentation : spec 03 (écart, `candidateUsage`, format 2), spec 04
  (délais des portes, Lighthouse), `PROTOCOL.md` (limites connues).

## Les choix faits et pourquoi

- **Limite du démarrage = max(pic sous charge × 2, limite de la
  construction)** (décision de Karim du 02/12, écart à la spec 03). La
  formule seule « pic × 2 » a été écartée : le candidat d'étalonnage est
  minimal (environ 24 Mo sous charge en local), et un vrai candidat avec
  framework serait tué. Une limite trop basse fabrique un faux échec que la
  règle 7 interdit d'invalider.
- **Pic de CPU sur des fenêtres d'une seconde**, et non la moyenne de #72 :
  sur l'oracle et les portes, le candidat attend surtout le navigateur. La
  moyenne reste enregistrée, pour information.
- **Plus haut pic de tous les conteneurs `candidate`** : chaque redémarrage
  du legacy par une porte recrée le candidat, avec un nouveau cgroup.
- **`candidateUsage` sans effet sur le verdict** : une mise à mort par la
  mémoire reste un échec du candidat, puisqu'il peut fabriquer sa
  consommation. Une nouvelle issue de phase a été écartée.
- **Délais des portes vérifiés contre la référence, jamais tirés du
  candidat d'étalonnage** : sur lui, plusieurs portes n'ont rien à examiner.
  En CI, aucun délai n'a eu à monter. Le plus juste est celui de la phase
  `gates`, 196011 ms pour 1800000 ms ; parmi les portes, celle du rôle,
  93211 ms pour 900000 ms.
- **Décidé seul** :
  - **lecture par `docker exec … cat`** plutôt que depuis l'hôte, comme
    l'étalonnage de #72 : le cgroup n'est pas lisible depuis l'hôte sous
    Docker Desktop ;
  - **`gateTimings` à la racine de `measure.json`** plutôt que dans chaque
    résultat de porte, pour ne pas toucher au format de l'ADR 0008 ;
  - **`MEASURE_FORMAT` reste 1**, contre ma proposition de la revue de
    conception : les deux champs sont facultatifs et ajoutés, comme `gates`
    à l'étape 4 ;
  - **`measureForCalibration`**, entrée propre à l'étalonnage : le verrou du
    banc n'est pas réentrant, et `migrabench calibrate` le tient déjà ;
  - **périmètre de la CI** : l'étalonnage se relance sur `runner/measure.ts`
    et `runner/candidate-start.ts`, pas sur `gates/` ni `oracle/`. Ces deux
    dossiers changent la charge sans changer le relevé, et l'étape 6
    réétalonne ;
  - **plafond de 3 Gio dans `memory-hog`** : sous le plafond de sécurité
    (4 Gio), il survit et le témoin échoue. Il exige donc la limite plus
    basse d'un étalonnage versionné, sans épuiser une machine sans limite.

## Difficultés rencontrées

- **Mesures locales invalides, `stack-not-from-this-copy`.** Cause : une
  autre session Claude, qui travaillait dans le worktree `migrabench-130`,
  lançait `npm test` et reconstruisait la pile depuis sa copie ; elle a
  aussi tenu le verrou (`refused-lock` à 01:14). Résolution :
  `npm run stack:up` juste avant chaque mesure ou étalonnage local.
- **Étalonnage coupé en cours par `StackNotFromCopy`.** Cause : j'avais
  modifié la spec 03 pendant le relevé. L'empreinte du contexte des images
  couvre les fichiers du dépôt. Résolution : `git stash` pendant chaque
  relevé réel, et aucune modification de l'arbre jusqu'à sa fin.
- **Étalonnage en échec à la fin, navigateur injoignable.** Cause : chaque
  mesure sous charge recrée la pile avec son propre jeton du navigateur,
  et celui de l'étalonnage ne valait plus. Résolution : versions du
  navigateur relevées avant les relevés sous charge (commit `e3ecd62`).
- **Test de la sonde instable** : il attendait 3 lectures en 90 ms, alors
  qu'un faux `docker` lancé par un shell est plus lent. Attente portée à
  400 ms.
- **Test écrit après le code** pour `underLoadValues` : sa fixture devait
  être un vrai `measure.json` avec `candidateUsage`, qui n'existait qu'après
  la sonde. Une mesure locale sur arbre propre (`619d945`) l'a fournie.
- **Commit intermédiaire non typé** : `619d945` laissait `cli.ts` appeler
  une option pas encore déclarée. Il a été corrigé au commit suivant, et
  rattrapé par `npm run typecheck`.
- **Suite complète rouge** : le test du périmètre de la CI attendait
  l'ancienne liste des chemins d'étalonnage, et le typage de deux tests de
  `measure-cases` manquait `oracle`. Les deux ont été corrigés.
- **Pic d'un conteneur tué** : `memory-hog` montre des pics de 17 Mo, sa
  dernière lecture, pas la mémoire qui l'a fait tuer. C'est écrit en limite
  dans la spec 03, et un relevé d'étalonnage tué est refusé.
- **Revue des normes** :
  - le job d'étalonnage ne se relançait pas sur la mesure qui porte ses
    relevés : `runner/measure.ts` et `runner/candidate-start.ts` ont été
    ajoutés à son périmètre ;
  - une mesure interrompue attendait une dernière lecture avant de tuer le
    candidat : `end({ immediately })` la saute ;
  - `begin` écrasait sans bruit un conteneur non clos : il lève désormais
    une erreur ;
  - `measureId` n'était pas vérifié : il l'est ;
  - le plafond de CPU était calculé deux fois : il ne l'est plus qu'une.
- **Revue de spec** :
  - la moyenne de CPU et l'issue de chaque porte manquaient aux relevés sous
    charge : elles ont été ajoutées ;
  - le maintien de `MEASURE_FORMAT` à 1 n'était pas justifié : il l'est dans
    le code et dans la spec 03 ;
  - la borne du pic de CPU par le plafond de sécurité n'était écrite nulle
    part : elle est dans la spec 03.

## Leçons

- **Une mesure réelle fige l'arbre** : l'empreinte du contexte des images
  couvre les fichiers du dépôt, et une modification en cours de relevé
  l'invalide. Préparer les modifications hors du dépôt, ou `git stash`
  pendant le relevé (étalonnage coupé pendant ce ticket).
- **La pile est partagée entre les copies et les sessions** : le verrou
  protège une exécution, pas l'identité de la pile entre deux. Relancer
  `npm run stack:up` juste avant une mesure locale (trois mesures invalides
  pendant ce ticket).
- **Tout état tiré au début d'un processus long peut être périmé par une
  sous-étape** : le jeton du navigateur, remplacé par chaque mesure. Relever
  ce qui dépend de l'état partagé avant de le déléguer.
- **Un relevé d'un processus tué n'est pas fiable** : seul le drapeau du
  noyau (`OOMKilled`) l'est. Ne pas tirer de limite d'un relevé tué.

## Vérifier soi-même

```sh
npm test -- tests/runner/candidate-usage.test.ts tests/runner/candidate-usage-probe.test.ts
```

Observé (sans le dernier commit de revue) : `Tests  10 passed (10)` pour le
premier fichier, `Tests  4 passed (4)` pour le second. Le dernier commit
ajoute deux tests à la sonde.

```sh
npm test -- tests/gates/gate-timeouts.test.ts
```

Observé sur `eab9e22` : `Tests  14 passed (14)`. Témoin : avec
`LIGHTHOUSE_TIMEOUT_MS` abaissé à 50000, `× gives gate lighthouse a timeout
of at least 50000 ms, 5 times its duration`.

```sh
npm run stack:up
node scripts/run-measure-case.ts memory-hog
```

Observé sur `f96768d`, arbre propre :
`memory-hog: results/diagnostic/20261202T012524Z-f96768d-defective-candidates-memory-hog is the expected measure (completed, ok, exit code 0).`
Ses trois conteneurs sont `oomKilled: true`.

```sh
npm run stack:up
npm run migrabench -- calibrate --readings 1 --under-load-readings 1
```

Observé sur `e3ecd62`, arbre propre :
`Calibration: results/diagnostic/calibration/20261202T011458Z-e3ecd62.json`.
Le résultat est de format 2, avec
`startBound: {memory: "build-limits", cpus: "build-limits"}`. Un relevé
sous charge a duré environ 9 minutes : oracle 184989 ms, portes 322130 ms.

## Pour aller plus loin

- L'étalonnage de format 2 en CI sur `main`, versionné dans une petite PR à
  part, comme pour #109. Il fera passer `environment.limits.start` des
  mesures à `provisional: false`.
- L'étape 5 lira `candidateUsage` pour dire « tué par sa limite » au lieu
  de « scénarios échoués », et posera les seuils Lighthouse.
- Une limite connue : les outils des portes (`tsc`, ESLint, audit) gardent
  les limites de la construction, non étalonnées sous charge.
- L'étape 6 réétalonne avant la première mesure comptée (`docs/PLAN.md`
  § 6).
