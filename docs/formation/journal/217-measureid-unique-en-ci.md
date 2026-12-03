# #217 · measureId non unique entre deux exécutions de CI lancées dans la même seconde

## Objectif

L'identifiant d'une mesure ne portait que la seconde, le commit court et le
candidat. Pendant #200, deux exécutions de « Mesures » (46997382438 et
46997390560) ont démarré dans la même seconde au même commit et se sont donné
le même nom, avec des contenus différents. Le contrôle de provenance exige que
`measureId` soit le nom du dossier : les deux ne pouvaient pas être
versionnées. En CI, l'identifiant dit désormais de quelle exécution il vient.

## Notions à connaître

- **`GITHUB_RUN_ID` et `GITHUB_RUN_ATTEMPT`** : le premier est unique pour
  chaque exécution de workflow d'un dépôt et ne change pas à la relance ; le
  second commence à 1 et augmente à chaque relance. Documentation officielle
  GitHub,
  [« Variables reference »](https://docs.github.com/en/actions/reference/workflows-and-actions/variables).
- **Rang** (`ORACLE_CI_RANK`) : le numéro d'une exécution complète dans un
  même job, 1 par défaut. Il vient de la spec de l'étape 2
  (`docs/specs/02-oracle.md`, `ciRun`).
- **Mesure comptée et provenance** : `scripts/counted-provenance.ts` (#97),
  contrôle hors ligne à chaque test et contrôle en ligne à l'ajout d'une
  mesure.

## Ce qui a été construit

- `runner/measure-id.ts` : en CI, `measureId` se termine par
  `-ci<runId>.<attempt>-<rank>` (`ciRunSuffix`). Hors CI, rien ne change.
- `scripts/counted-provenance.ts` : `measureIdProblems` refuse un identifiant
  dont la fin cite une autre exécution que `environment.ciRun`.
- `docs/specs/03-candidate-runner.md` : la forme de l'identifiant.
- Tests : `tests/runner/measure-id.test.ts` (les deux exécutions homonymes de
  #217), `tests/counted-provenance.test.ts`,
  `tests/runner/counted-measure.test.ts`.

## Les choix faits et pourquoi

- **Le même suffixe que les résultats d'oracle et d'étalonnage**, la piste de
  l'issue. Écarté : ajouter les millisecondes, qui réduit la collision sans
  l'exclure et ne dit pas d'où vient la mesure.
- **L'environnement est un paramètre de `measureId`, `process.env` par
  défaut.** Les tests donnent le leur et passent à l'identique en CI et en
  local. `runner/measure.ts` ne change pas.
- **Le suffixe est contrôlé quand il est là, pas exigé.** Les mesures
  comptées déjà versionnées ne l'ont pas, et une mesure comptée versionnée ne
  se retire ni ne se renomme.
- **Rien sous `oracle/`.** `ciRunSuffix` répète la forme de `resultFileName`
  (`oracle/ci-run.ts`) : modifier ce dossier relançait « Mesures » et la
  preuve de l'oracle pour un nom.
- **`measureTime` reste tel quel** : il ne lit que le début de l'identifiant,
  qui n'a pas changé.

## Difficultés rencontrées

Aucune difficulté relevée pendant la session.

## Leçons

Aucune leçon relevée pendant la session.

## Vérifier soi-même

Observé à `0f492c2`, arbre propre.

```sh
npm test -- tests/runner/measure-id.test.ts tests/counted-provenance.test.ts tests/runner/counted-measure.test.ts
```

`Test Files 3 passed (3)`, `Tests 42 passed (42)`.

```sh
npm test
```

`Test Files 141 passed (141)`, `Tests 1926 passed (1926)`.

## Pour aller plus loin

- La première mesure comptée faite après ce ticket porte le suffixe ; la
  campagne de l'étape 6 le versionnera.
- Limite : deux mesures du même candidat démarrées dans la même seconde, dans
  le même job et avec le même rang, auraient encore le même nom. Le verrou du
  banc empêche qu'elles tournent ensemble sur une même machine.
- La forme du suffixe vit à deux endroits (`runner/measure-id.ts`,
  `oracle/ci-run.ts`) : les réunir au prochain changement de `oracle/`.
