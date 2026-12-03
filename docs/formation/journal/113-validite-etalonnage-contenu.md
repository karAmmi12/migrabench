# #113 · Validité d'un étalonnage jugée sur le contenu, pas sur l'identifiant d'image

## Objectif

Les délais et les limites d'une mesure sortent d'un étalonnage, mais rien ne
disait si cet étalonnage valait encore : le plus récent de la CI était
appliqué, quel que soit son contenu. La règle suivie pendant #74, comparer
l'empreinte de l'image d'exécution, répondait toujours « changé », car cette
empreinte change à chaque construction. Un étalonnage périmé peut fixer une
limite trop basse, donc un faux échec que la règle 7 de `PROTOCOL.md` interdit
d'invalider.

## Notions à connaître

- **Index d'image OCI** : l'identifiant d'une image peut désigner un index, qui
  pointe vers un manifeste par plateforme et, avec BuildKit, vers un manifeste
  d'attestation. Spécification :
  <https://github.com/opencontainers/image-spec/blob/main/image-index.md>.
- **Attestations de construction** : BuildKit joint à une image des métadonnées
  sur sa construction, qui changent d'une construction à l'autre.
  <https://docs.docker.com/build/metadata/attestations/>.
- **`git ls-files`** : liste les fichiers suivis par Git ; l'empreinte des
  entrées ne lit qu'eux.
  <https://git-scm.com/docs/git-ls-files>.
- **`git merge-base --is-ancestor`** : dit si un commit est dans l'historique
  d'un autre ; un commit disparu d'une fusion en squash n'y est pas.
  <https://git-scm.com/docs/git-merge-base>.

## Ce qui a été construit

- `runner/calibration-inputs.ts` : la liste déclarée des entrées de
  l'étalonnage, leur empreinte sur la copie du dépôt et à un commit.
- `runner/calibration.ts`, `runner/calibration-results.ts` : la raison d'une
  péremption (`calibrationStaleness`, `platformStaleness`) et le choix de
  l'étalonnage appliqué.
- `runner/calibrate.ts` : le résultat enregistre
  `environment.calibrationInputs`.
- `runner/limits.ts`, `runner/counted.ts`, `runner/measure.ts`,
  `runner/verdict.ts` : la citation dit `valid`, les deux empreintes et la
  raison ; `--counted` refuse un étalonnage périmé ; nouvelle cause
  d'invalidité `calibration-stale` en préparation.
- `score/profile.ts`, `score/campaign-file.ts` : le score refuse une mesure
  comptée dont les deux empreintes diffèrent.
- `scripts/ci-scope.ts` : le nouveau module relance « Mesures ».
- `docs/specs/03-candidate-runner.md` (« Validité d'un étalonnage »),
  `docs/specs/05-score.md`, `docs/PLAN.md` (étape 6 : une campagne commence par
  un étalonnage), `GLOSSARY.md`, `PROTOCOL.md`.
- Tests : `tests/runner/calibration-inputs.test.ts`,
  `tests/runner/versioned-calibrations.test.ts`,
  `tests/runner/counted-measure.test.ts`, et la vraie mesure de diagnostic
  `tests/fixtures/local-90b91a8/`.

## Les choix faits et pourquoi

La revue de conception (13 cas, commentaire de l'issue) a été validée en
entier ; le mainteneur a ajouté la conséquence à écrire au plan de l'étape 6.

- **Une empreinte des fichiers**, pas une empreinte d'image. Écartés : le
  manifeste par plateforme, seconde piste de l'issue (sur deux constructeurs
  Docker neufs, en local, le même Dockerfile donne deux manifestes, la couche
  de `WORKDIR` et la configuration portant l'heure de construction) ;
  `imageContexts` de #102, dont le contexte est toute la racine, `docs/`
  compris.
- **La charge fait partie des entrées** : portes, oracle et legacy changent le
  pic de mémoire et de CPU sous charge. Écarté : ne juger que sur la
  construction et le démarrage, au risque d'une limite de démarrage trop basse.
- **Le fichier entier compte**, commentaires compris. Écarté : une liste de
  changements « sans effet » tenue à la main. Un refus pour rien coûte un
  étalonnage, un étalonnage périmé accepté coûte un verdict.
- **La machine ne périme rien, la plateforme de construction si.** Les deux
  derniers étalonnages ont tourné sur 2 puis 4 CPU : exiger la même machine
  refuserait presque toujours.
- **Aucun recalcul pour les quatre étalonnages d'avant** : ils n'ont rien
  déclaré. `--counted` est donc refusé jusqu'au prochain étalonnage de CI
  versionné.
- **Un diagnostic garde les mêmes limites** sous un étalonnage périmé, et le
  dit. Écarté : retomber au plafond de sécurité, qui aurait changé les limites
  des candidats défectueux de « Mesures ».
- **Ce qu'un résultat déclare se recalcule à son commit**, qui doit être dans
  l'historique.
- **Le job `calibration` ne suit pas la liste des entrées** : il se relancerait
  à chaque PR de porte ou d'oracle.

Décidé seul :

- `scripts/generate-tomcat-users.ts` ajouté à la liste validée : le Dockerfile
  du legacy le copie. Un test relève les `COPY` des images de la pile et la
  fermeture des imports de `runner/calibrate.ts`.
- La liste est une constante du code, et chaque résultat recopie ses chemins :
  un résultat se recalcule avec la liste de son époque.
- Champs : `environment.calibrationInputs` (`paths`, `files`, `digest`) dans le
  résultat ; `valid`, `calibrationInputsDigest`, `measureInputsDigest`, `stale`
  dans `environment.limits.calibration`.
- Le score contrôle aussi un run comparé à la campagne, pas seulement le
  fichier de campagne.
- Un diagnostic sur une autre plateforme de construction ajoute cette raison à
  sa citation.

## Difficultés rencontrées

- **La liste validée oubliait un fichier.** La lecture de
  `fixtures/legacy-app/Dockerfile`, avant le code, a montré qu'il copie
  `scripts/generate-tomcat-users.ts`. Ajouté, avec le test sur les `COPY`.
- **Un test du score supposait le relais « complet ».** Le candidat de
  référence est « pas une migration » face à ses propres références, à cause de
  la porte du relais. Le test vérifie seulement que le run n'est pas refusé.
- **Deux fichiers de tests presque homonymes.** Un
  `versioned-calibration.test.ts` a été écrit à côté de
  `versioned-calibrations.test.ts`, qui existait ; fusionnés avec les
  corrections de revue.
- **Le nouveau module ne relançait pas « Mesures »** (revue de spec,
  bloquant ; la suite complète le montrait aussi, 2 échecs). Les portes
  importent `calibration.ts`, qui importe `calibration-inputs.ts`, absent des
  chemins de `measures`. Ajouté à `scripts/ci-scope.ts`, et le commentaire sur
  les chemins de `calibration`, devenu faux, réécrit.
- **Trois tests auraient cassé au premier réétalonnage versionné** (revue de
  spec). Leur copie du banc emportait tous les étalonnages, et un vrai résultat
  plus récent aurait été choisi à la place de celui du test. Reproduit avec un
  résultat valable non suivi (3 échecs sur 5), puis la copie n'emporte qu'un
  étalonnage versionné (5 réussis avec le même résultat présent).
- **Un étalonnage perdu par un squash passait le test** (revue de spec). Le job
  `tests` récupère les têtes de PR, donc le commit restait trouvable. Le test
  exige qu'il soit dans l'historique de `HEAD`, avec un témoin sur un dépôt
  temporaire.

La revue des normes n'a relevé aucune violation dure.

## Leçons

- Une empreinte d'image n'identifie pas un contenu : le vérifier par une
  construction répétée, sur un constructeur neuf, avant de s'y fier. Le
  constructeur local, avec son cache, montrait un manifeste stable.
- Un test qui copie le dépôt doit choisir les résultats versionnés qu'il
  emporte : sinon le prochain résultat versionné le casse.
- Ajouter un module importé par les portes change les chemins de « Mesures » :
  lancer `tests/ci-scope.test.ts` avec les tests ciblés, pas seulement à la
  suite complète.
- « Commit trouvable » et « commit dans l'historique » ne sont pas la même
  preuve quand la CI récupère les têtes de PR.

## Vérifier soi-même

Observé à `9ed65c1`, arbre propre.

```sh
npm test
```

`Test Files 145 passed (145)`, `Tests 2014 passed (2014)`.

```sh
npm test -- tests/runner/calibration-inputs.test.ts tests/runner/calibration.test.ts tests/runner/counted-measure.test.ts tests/runner/versioned-calibrations.test.ts tests/score/campaign-file.test.ts
```

`Test Files 5 passed (5)`, `Tests 82 passed (82)`.

```sh
npm run migrabench -- measure --counted --candidate fixtures/reference-candidate
```

Rien n'est écrit. En local, sur la branche : `refused-counted`, avec trois
conditions, dont `the calibration is stale:
results/calibration/20261202T032221Z-5e25353-ci46801879667.1-1.json: it records
no calibration inputs`.

```sh
node -e 'const m=require("./tests/fixtures/local-90b91a8/results/diagnostic/20261203T152809Z-90b91a8-reference-candidate/measure.json");console.log(m.verdict.category, m.environment.limits.calibration.valid, m.environment.limits.calibration.stale)'
```

`completed false it records no calibration inputs; it records no build
platform, the one of this measure is linux/arm64` : la mesure de diagnostic sur
la vraie pile, au commit `90b91a8`, arbre propre.

## Pour aller plus loin

- Étape 6 : refiger les bases d'avis, étalonner sur `main`, versionner le
  résultat, puis seulement mesurer (`docs/PLAN.md`). Jusque-là, le cas
  `reference-counted` d'un « Mesures » lancé sur `main` est refusé.
- Limites : une machine de CI plus lente que celle de l'étalonnage n'est
  couverte que par les multiples (`PROTOCOL.md`) ; le score ne lit que les deux
  empreintes, pas `valid` (une mesure comptée complète à `valid: false` ne peut
  venir que d'une édition à la main) ; aucun test ne couvre un diagnostic sur
  une autre plateforme, seulement la vraie mesure de `90b91a8`.
- ADR 0005 pour les résultats versionnés ; #108 pour l'interruption d'un
  étalonnage et `buildPlatform`.
