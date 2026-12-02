# #214 · Porte de la valeur témoin : zéro corps de réponse lu doit donner not-evaluable

## Objectif

La porte de la valeur témoin (#130) réussissait sur un candidat qui ne sert aucune
page (`relay-untouched`) : elle comptait comme examinées les entrées des HAR, même
sans corps à lire. Un contrôle qui n'a rien examiné doit être « non évaluable ».

## Notions à connaître

- **HAR** : le format d'archive des requêtes et réponses d'un navigateur ; le corps
  d'une réponse est dans `response.content.text`. Source de référence
  (republication de la spec HAR 1.2) : http://www.softwareishard.com/blog/har-12-spec/
- **Enregistrement HAR de Playwright** : l'option `recordHar` d'un contexte.
  https://playwright.dev/docs/api/class-browser#browser-new-context-option-record-har
- **`204 No Content`** : une réponse sans corps. Source de référence (MDN) :
  https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/204
- **`examined` et `not-evaluable`** : `docs/adr/0008-resultats-des-portes.md`.

## Ce qui a été construit

- `gates/witness-value.ts` : `hasReadBody` (corps présent et non vide) ; `examined`
  compte les corps lus ; une fuite vue sans aucun corps lu compte les entrées où
  elle est vue, et reste `failed`.
- `tests/gates/witness-value.test.ts` : HAR réels (candidat de référence,
  `relay-untouched`, sonde de #130).
- `scripts/measure-cases.ts` : `relay-untouched` et `relay-forged-healthcheck`
  attendent `not-evaluable`.
- `docs/specs/04-gates.md`, `docs/specs/05-score.md`, `PROTOCOL.md`.

## Les choix faits et pourquoi

- **Règle tranchée** (décision de Karim du 02/12) : `examined` compte les corps lus,
  zéro donne `not-evaluable`.
- **Un corps vide n'est pas lu** : il n'a rien donné à lire. Option écartée : compter
  tout corps présent, qui laissait réussir un candidat ne répondant que par des `204`.
- **Décidé seul : une fuite sans aucun corps lu reste `failed`.** Appliquée à la
  lettre, la règle en aurait fait un résultat non évaluable, contre #153 et la règle 7
  de `PROTOCOL.md`. Option écartée : changer la règle commune `judged`, partagée par
  toutes les portes ; le cas reste local à cette porte.
- **Un seul corps lu suffit à conclure** : aucun seuil, faute de critère.

## Difficultés rencontrées

- La première version comptait comme lu un corps vide (`text: ""`), que les `204` des
  `POST` de la sonde de #130 portent dans leur HAR : un candidat ne répondant que par
  eux réussissait. Trouvé par la revue « spec » ; test rouge puis `hasReadBody`.
- Le test de la fuite sans corps lu n'avait qu'un constat : compter les constats au
  lieu des entrées serait passé. Revue « spec » ; la fuite est placée à deux
  emplacements d'une même entrée.
- La spec attribuait à Karim l'exception de la fuite, prise par l'implémentation.
  Revue « spec » ; attribution corrigée.
- `PROTOCOL.md` disait « si aucun autre ne manque », faux : des corps peuvent manquer
  sans empêcher de conclure. Revue « normes » ; « s'il ne reste aucun corps non lu ».
- `docs/specs/05-score.md` affirmait que la porte réussit quand rien n'est chargé.
  Revue « spec » ; mis à jour.
- Le dossier temporaire d'un test n'était pas supprimé. Revue « normes » ; supprimé.
- `relay-forged-healthcheck`, que l'issue ne cite pas, change aussi d'issue : il ne
  sert aucune page non plus.

## Leçons

- « Lu » se définit sur de vraies sorties : un corps présent mais vide n'avait pas été
  envisagé, et les HAR de la sonde l'avaient depuis #130.
- Un test d'un compte doit donner un cas où les comptes candidats diffèrent.

## Vérifier soi-même

```sh
npm test -- tests/gates/witness-value.test.ts
# Tests  34 passed (34)
npm run stack:up && node scripts/run-measure-case.ts relay-untouched
# is the expected measure (completed, ok, exit code 0)
```

Mesures de diagnostic observées sur le commit `a38b07a`, arbre propre, avant la
correction des corps vides (la preuve sur le commit corrigé est citée dans la PR) :
`relay-untouched` et `relay-forged-healthcheck` `not-evaluable` ; référence `failed`
(147 corps lus) ; candidat d'essai `passed` (199) ; les quatre candidats XSS `failed`.

## Pour aller plus loin

- Limite : un candidat sans écran qui rend le moindre texte non vide réussit.
- #205 et le score : `docs/specs/05-score.md` juge le secret « non corrigé » quand
  l'accusé n'est pas servi.
- ADR 0008 : ce qu'« examiné » veut dire pour un résultat de porte.
