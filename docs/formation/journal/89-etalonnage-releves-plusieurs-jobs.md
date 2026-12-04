# #89 · Étalonnage : répartir les relevés sur plusieurs jobs de CI et garder le maximum

## Objectif

Les relevés d'un étalonnage venaient d'un seul job de CI, donc d'une seule
machine, alors que le délai de construction qui en sort variait de 20 060 à
50 550 ms entre les quatre étalonnages versionnés. Une mesure pouvait tomber
sur une machine plus lente que celle de l'étalonnage. Les relevés se font
maintenant sur cinq jobs, et un dernier job les assemble en un résultat, ou
refuse. Chaque mesure relève aussi les CPU de sa machine.

## Notions à connaître

- **Matrice de jobs** : `strategy.matrix` lance un job par valeur d'une
  liste ; `fail-fast: false` laisse les autres jobs finir quand l'un échoue. —
  [GitHub Docs : Running variations of jobs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/run-job-variations)
- **`!cancelled()`** : la condition fait tourner un job même quand un job
  dont il dépend a échoué, sans le faire tourner sur une exécution annulée. —
  [GitHub Docs : Expressions](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions)
- **Relances et tentatives** : une relance garde l'exécution et augmente le
  numéro de tentative ; « Re-run failed jobs » ne refait que les jobs en échec
  et ceux qui en dépendent. —
  [GitHub Docs : Re-running workflows and jobs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)
- **Artefacts d'une matrice** : les noms d'artefacts doivent être uniques ;
  `download-artifact` en réunit plusieurs par `pattern` et `merge-multiple`. —
  [upload-artifact v7.0.2](https://github.com/actions/upload-artifact/blob/v7.0.2/README.md),
  [download-artifact v8.0.2](https://github.com/actions/download-artifact/blob/v8.0.2/README.md)
  (README des versions épinglées)
- **`docker run --cpus`** : fixe la part des CPU qu'un conteneur peut
  utiliser ; la borne de CPU de l'étalonnage en dépend (#72). —
  [Docker Docs : Resource constraints](https://docs.docker.com/engine/containers/resource_constraints/)

## Ce qui a été construit

- `runner/calibration-assembly.ts` : le plan déclaré (5 parties de 5 relevés,
  3 relevés sous charge sur les parties 1 à 3), le type d'une **partie**,
  l'assemblage en un résultat de **format 3**, et `calibrationDefects`, qui dit
  ce qui dément un résultat versionné. Fonctions pures, sans pile ni Git.
- `runner/calibrate.ts` et `runner/cli.ts` : `migrabench calibrate --part <k>`
  écrit une partie sous `results/diagnostic/calibration-parts/` ;
  `--assemble <dossier>` réunit les parties ; sans option, l'étalonnage reste
  celui d'une seule machine, jamais appliqué.
- `.github/workflows/calibration.yml` : un job `calibration-part` par partie,
  puis le job `calibration` qui assemble et publie le résultat.
- `runner/measure.ts` : `environment.machineCpus` dans chaque `measure.json`.
- `scripts/ci-scope.ts` : le nouveau module relance l'étalonnage sur une PR.
- `tests/runner/calibration-assembly.test.ts`, `tests/calibration-workflow.test.ts`,
  `tests/runner/versioned-calibrations.test.ts` : refus, workflow et contrôle
  des résultats versionnés.
- `docs/specs/03-candidate-runner.md` (« Relevés sur plusieurs machines ») et
  `README.md`.

## Les choix faits et pourquoi

- **#89 traité en ticket de verdict**, pas en ticket léger : retenu, parce
  qu'il change les limites appliquées aux candidats ; écarté, coder sans revue
  de conception. Dix cas ont été listés sur l'issue et validés avant le code.
- **Borne de CPU = minimum des machines** (décision de Karim) : écarté, le
  maximum, qui rendrait invalide toute mesure tombée sur une machine à 2 CPU
  et fragiliserait la phase D. Le minimum donne les mêmes ressources à chaque
  mesure sur n'importe quel runner.
- **5 jobs** (décision de Karim) : écarté, 3 jobs, moins de chances de tomber
  sur une machine lente.
- **Aucun résultat si une partie manque, et même tentative exigée** : écarté,
  assembler ce qui existe ou accepter « Re-run failed jobs », qui permettrait
  de retirer un tirage défavorable.
- **Une partie n'a pas la forme d'un résultat** (ni maximum ni limites, hors
  de `results/calibration/`) : sinon la partie d'une machine rapide pourrait
  être versionnée seule.
- **Maximum sur tous les relevés, aucun écarté** : une machine lente fixe les
  délais ; écarter des valeurs demanderait une règle choisie à l'œil.
- **Aucune exigence de machines différentes** : GitHub ne le garantit pas, et
  relancer jusqu'à obtenir un mélange serait un tri.
- **L'assemblage garde l'id de job `calibration`** : `scripts/ci-scope.ts`
  cherche ce nom pour savoir si l'étalonnage a réussi sur la PR.
- **Les images construites sur place ne sont pas comparées entre parties**
  (elles changent à chaque construction, #113) ; chaque partie enregistre les
  siennes.
- **CPU d'une machine = le plus petit des CPU de l'hôte et de ceux vus par
  Docker** (décidé seul) : c'est Docker qui refuse un `--cpus` trop grand.
- **`CALIBRATION_PLAN` est lié au format 3** (décidé seul) : changer le plan
  demandera un nouveau format, sans quoi les résultats versionnés seraient
  refusés.

## Difficultés rencontrées

- **Attente fausse sur `startBound`** (test rouge après implémentation) : le
  test attendait `machine-cpus` quand une machine à 2 CPU entre dans la
  matrice. Cause : avec un pic sous charge faible, le démarrage reprend la
  limite de la construction, déjà bornée, et dit `build-limits`. Résolution :
  attente corrigée, et un test à part avec un pic élevé pour `machine-cpus`.
- **Test du workflow trop large** : l'interdiction de lancer l'étalonnage sans
  `exec` attrapait aussi l'étape d'assemblage, qui ne touche pas la pile.
  Resserrée à `calibrate --part`.
- **Une partie seule pouvait être versionnée** (bloquant, revue de spec) : sans
  champ `format`, `calibrationDefects` ne trouvait rien. Correction : seuls les
  formats 1, 2 et 3 sont des résultats ; le reste est refusé.
- **Relevés dupliqués acceptés** (bloquant, revue de spec) : seul le nombre
  était vérifié. Correction : dans chaque partie, les relevés sont numérotés de
  1 à leur nombre, et aucun relevé d'une partie hors du plan n'est accepté.
- **Pics sous charge modifiables** (à corriger, revue de spec) : les limites du
  démarrage se recalculaient depuis des valeurs jamais confrontées. Correction :
  les pics sont comparés au `candidateUsage` de leur mesure.
- **`calibrate` sans `--part` échouait en CI** (à corriger, revue de spec) :
  l'assemblage exigeait le plan déclaré, après tous les relevés. Correction :
  `assembleSingleMachine`, et le plan déclaré exigé du résultat versionné.
- **Format rétrogradé** (à corriger, revue de spec) : `format: 2` ôtait tout
  contrôle. Correction : la liste des quatre résultats d'avant #89 est fixée
  par un test.
- **Nom de l'artefact final sans tentative** (à corriger, revue de spec) : les
  noms d'artefacts doivent être uniques. Correction : `calibration-<tentative>`.
- **Champ d'environnement inconnu perdu en silence** (remarque, revue des
  normes) : il disparaissait du résultat sans être comparé. Correction :
  l'assemblage le refuse.
- **Parties de test construites, pas copiées** (revue des normes) : le vrai
  résultat dont elles sont découpées est de format 2 et ne porte ni
  `buildPlatform` ni `calibrationInputs`, et aucune vraie partie n'existait
  avant la CI de la PR. Correction : après elle, les parties et le résultat
  réels sont copiés sous `tests/fixtures/ci47228518130/`, avec leur provenance,
  et un test refait ce résultat depuis ces parties.

## Leçons

- Un contrôle « le résultat est complet » doit refuser ce qui n'est pas un
  résultat : la première version répondait « rien à dire » à une partie seule.
- Compter ne suffit pas à prouver qu'aucun élément ne manque : il faut
  vérifier leur identité (les numéros des relevés).
- Une fixture d'un format neuf n'existe qu'après le premier vrai run : prévoir
  de la remplacer avant la fusion.
- Quand un format ancien échappe à un contrôle, il faut fermer la liste des
  fichiers anciens, sinon le contrôle se contourne en rétrogradant.
- Un ticket annoncé léger qui change une limite appliquée aux candidats est un
  ticket de verdict : la revue de conception a fixé la borne de CPU et ajouté
  la provenance `machineCpus` avant la première ligne de code.

## Vérifier soi-même

Au commit `4eaf844`, arbre propre :

```sh
npm test && npm run typecheck
```

Observé : `Test Files  152 passed (152)`, `Tests  2201 passed (2201)` ;
`typecheck` sans erreur.

```sh
npx vitest run tests/runner/calibration-assembly.test.ts tests/calibration-workflow.test.ts tests/runner/versioned-calibrations.test.ts
```

Observé : `Test Files  3 passed (3)`, `Tests  75 passed (75)`.

```sh
bash scripts/check-pinned-actions.sh .github/workflows; echo $?
```

Observé : aucune autre sortie que `0`.

```sh
python3 -I -c "
import json,glob
for f in sorted(glob.glob('results/calibration/*.json')):
    d=json.load(open(f)); print(f.split('/')[-1], d['format'], d['environment']['machine']['cpus'], d['limits']['buildTimeoutMs'], d['limits']['buildCpus'])
"
```

Observé (fichier, format, CPU, délai de construction en ms, limite de CPU) :

```
20261123T215140Z-344b70c-ci45273672040.1-1.json 1 2 50550 1.95
20261123T225559Z-6a135fe-ci45284030833.1-1.json 1 2 48970 2
20261124T232316Z-aeb3037-ci45509307133.1-1.json 1 2 39405 1.89
20261202T032221Z-5e25353-ci46801879667.1-1.json 2 4 20060 2.57
```

## Pour aller plus loin

- #239 (phase D) : le prochain étalonnage versionné sera le premier de
  format 3. D'ici là, les mesures comptées sont refusées : `runner/` et
  `calibration.yml` sont des entrées de l'étalonnage.
- Limite connue : une mesure peut tomber sur une machine plus lente que toutes
  celles relevées, et rien n'empêche de lancer deux étalonnages au même commit
  pour versionner le plus favorable.
- ADR 0003 : pourquoi le candidat d'étalonnage a la forme d'un vrai candidat.
