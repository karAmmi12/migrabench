# #197 · Étape 5 · S1. Profil d'un run (fil traceur)

## Objectif

Une mesure produit des dizaines de résultats nommés et 38 scénarios, mais rien
ne disait encore ce qu'ils valent ensemble. Le ticket construit le premier
morceau du score : le **profil d'un run**. Chaque résultat y est rangé dans un
critère de `PROTOCOL.md` et comparé au legacy de la même campagne, présenté par
le candidat de référence. Le profil donne aussi l'état de chaque critère, le
bandeau des défauts bloquants, les défauts introduits et la catégorie du run,
sans aucun nombre global (ADR 0011). Le format JSON du profil, fixé ici, sert
aux tickets suivants du score (#198 à #203).

## Notions à connaître

- **Profil plutôt que note** : le score d'un candidat n'est pas un nombre. Un
  critère porte un état (meilleur, égal, pire, mixte, sans référence) et des
  listes de noms, pour qu'un bon résultat ne compense jamais une faille.
  Source : ADR 0011 (`docs/adr/0011-profil-compare-au-legacy.md`).
- **Résultat jugé, résultat relevé, cinq issues** : `passed`, `failed`,
  `not-evaluable`, `errored` pour un jugé, `measured` pour un relevé. Seule
  `gateResultPassed` dit « réussi » ; aucun autre module ne compare une issue à
  `"passed"`. Source : ADR 0008 (`docs/adr/0008-resultats-des-portes.md`) et
  `gates/result.ts`.
- **Statut d'un test Playwright** : `outcome()` vaut `expected`, `unexpected`,
  `flaky` ou `skipped`. `flaky` désigne un test qui réussit après une relance
  (« Test that passes on a second retry is 'flaky' »). L'oracle tourne avec
  `retries: 0`, donc un `flaky` ne peut pas exister. Source : documentation
  officielle, https://playwright.dev/docs/api/class-testcase
- **Contexte de construction Docker** : c'est l'ensemble des fichiers que la
  construction peut lire. `.dockerignore` en retire des fichiers. Dans ce banc,
  le contexte est la racine du dépôt, et son empreinte sert d'étiquette aux
  images de la pile (#102). Modifier un fichier suivi change donc l'empreinte.
  Source : documentation officielle,
  https://docs.docker.com/build/concepts/context/
- **Variante d'une vraie fixture** : un test qui imite un fichier du banc part
  d'une copie réelle et ne change que ce qu'il regarde (`variant` de
  `tests/real-fixtures.ts`, #115).

## Ce qui a été construit

- `score/criteria.ts` contient la table versionnée résultat → critère : les 53
  résultats des douze portes, chacun avec son critère, sa façon de se comparer
  (`compared`, `no-reference`, `pending-threshold`, `witness`, `run`) et sa
  sorte. Le fichier porte aussi la liste `BLOCKING` de l'ADR 0011 et
  `criteriaTableProblems`, qui confronte la table au registre des portes.
- `score/profile.ts` contient quatre fonctions :
  - `runProfile`, le profil d'un run ;
  - `runCategory`, la catégorie du run ;
  - `compareToReference`, la comparaison au legacy, critère par critère, avec
    les défauts introduits ;
  - `blockingBanner`, le bandeau des défauts bloquants.

  Le fichier définit aussi les types du format `run-profile/1` et `ScoreError`,
  l'erreur levée pour toute entrée que le score refuse.
- `tests/score/criteria.test.ts` et `tests/score/profile.test.ts` couvrent la
  table, les témoins du ticket, les refus et le garde-fou « aucun nombre
  global ».
- `tests/fixtures/ci46787663351/` reçoit les copies de quatre vraies mesures au
  commit `4658b8a` : référence, mesure invalide, `relay-forged-healthcheck` et
  `relay-untouched`. Leur provenance est complétée dans `PROVENANCE.md`.
  `tests/real-fixtures.ts` y ajoute `FULL_REGISTRY_MEASURES`.
- `tests/gates/passed-rule.test.ts` couvre maintenant `score/` et `report/`.
- `PROTOCOL.md` : dans la table des métriques, `as-text/*` passe en fidélité,
  avec un renvoi à l'ADR 0011.
- `tsconfig.json` inclut `score/`.

## Les choix faits et pourquoi

Les points 1 à 13 sont ceux de la revue de conception, validée par Karim le
02/12 (commentaires de #197).

- **Relais hors critère** (point 1). Le legacy échoue `legacy-port-untouched`
  par construction. Comparé, ce résultat donnerait « meilleur » à toute vraie
  migration. Il décide donc seulement de la catégorie « pas une migration ».
- **Témoin du rejeu sans effet** (point 2). Un candidat conforme dont le jeton
  anti-CSRF tourne côté client échoue `role-replay-control`. Le compter
  « pire » le pénaliserait sans défaut. Son échec rend déjà `role-replay` non
  évaluable, ce qui le met au bandeau.
- **Référence non concluante** (point 3). Si le legacy est `not-evaluable` ou
  `errored` sur un résultat, la ligne passe en `reference-not-evaluable` et
  elle est listée. Écarté : dire « égal » ou « meilleur » sur une comparaison
  qui n'a pas eu lieu.
- **Scénarios comparés un à un ; `unreached` compte comme un échec**
  (point 4). Écarté : comparer `passRate`, une proportion qui cacherait une
  substitution (ADR 0011).
- **`as-text/*` en fidélité** (point 5, décision de Karim). Assainir n'est pas
  une faille, c'est une perte de fidélité. `PROTOCOL.md` est corrigé dans la
  même PR pour qu'il n'y ait plus deux classements.
- **Refus d'une mesure hors registre** (point 7). Une mesure terminée qui n'a
  pas exactement les résultats de la table est refusée. Un profil partiel
  compterait « égal » ce qui n'a pas été mesuré.
- **Deux niveaux de fonctions** (point 9). `compareToReference` ne regarde ni
  la catégorie ni le relais, ce qui permet au témoin « legacy contre
  lui-même ». `runProfile` n'ajoute critères, bandeau et défauts introduits
  qu'à un run complet. Pour un run non complet, ces champs sont absents, pas
  vides.
- **Fixtures** (point 12, décision de Karim). Les témoins « mixte » et
  « faille au bandeau » sont des variantes de la vraie mesure de référence de
  l'exécution 46787663351, dont seules des issues nommées changent. Ces
  fixtures seront remplacées par de vraies mesures de candidats défectueux lors
  de la campagne de démonstration. En relisant l'artefact de cette exécution,
  j'y ai trouvé trois autres vraies mesures au même commit, que la revue de
  conception ignorait. Elles servent telles quelles au run complet, au « pas
  une migration » et à la mesure invalide.
- **Décidé seul : la règle des statuts de scénario est copiée** de
  `oracle/collect.ts` (`statusOf`, non exportée) dans `score/profile.ts`.
  L'option écartée, exporter `statusOf`, touchait `oracle/`, ce qui relance le
  job « Mesures » d'une quarantaine de minutes (`scripts/ci-scope.ts`). Garde-fou :
  le score recompte les statuts et refuse un `oracle.json` dont le compte ne
  redonne pas `oracle.summary` de la mesure. Recours prévu : exporter `statusOf`
  au prochain ticket qui touche `oracle/`.
- **Décidé seul : la référence doit avoir son `oracle.json`** et le registre
  complet. Sans eux, aucune comparaison de scénario n'est possible.
- **Décidé seul : le format `run-profile/1` est une chaîne.** Ainsi, la racine
  du profil ne porte aucun nombre, ce que le test « aucun nombre global »
  vérifie. Ce test admet des nombres sous `values`, `findings`, `oracleSummary`,
  `memoryLimit` et `candidateCpuThrottling` : les valeurs et constats recopiés
  d'un résultat, le résumé de l'oracle, la mention de la limite de mémoire et
  le freinage CPU que l'ADR demande de joindre à Lighthouse.
- **Décidé seul : la mention « tué par sa limite »** cite
  `environment.limits.start` avec sa `source` et son `provisional`. Sur la
  mesure de référence, la limite du démarrage est `provisional: true`
  (`source: build-limits`), pas celle d'un étalonnage du démarrage (point 11).

## Difficultés rencontrées

- **Fait faux dans la revue de conception.** J'y avais écrit qu'aucune vraie
  mesure d'un autre candidat n'existait avec les douze portes au commit d'une
  référence. Je n'avais regardé que les fichiers versionnés. Au téléchargement
  de l'artefact `measures-reference` de l'exécution 46787663351, trois mesures
  de plus sont apparues au commit `4658b8a`. Correction : un commentaire de
  #197 rectifie le fait, et les trois mesures deviennent des fixtures copiées.
- **Revue de spec : `flaky` accepté sans erreur.** Le point 4 validé disait
  qu'un `flaky` est une erreur du score, mais `scenarioResult` le rangeait en
  `failed`. Correction : `ScoreError`, avec un test rouge puis vert.
- **Revue de spec : étalonnage mal comparé.** Tout l'objet `calibration` était
  comparé, fichier compris, et deux mesures sans étalonnage passaient le
  contrôle (`null === null`). Correction : seule l'empreinte est comparée, et
  une mesure sans étalonnage est refusée.
- **Revue de spec : mauvaise raison de refus.** Une mesure invalide d'un autre
  commit était refusée comme « autre campagne », pas comme invalide.
  Correction : la catégorie se décide avant les contrôles de la paire.

  Les trois tests ajoutés pour ces corrections échouent sur le code d'avant
  (3 échecs, 45 réussites) et passent après (48 réussites).
- **Revue des normes : homonyme et clé dupliquée.** Le nom `Comparison`
  désignait deux types, et la clé « porte nom » était fabriquée à plusieurs
  endroits. Correction : l'interface est renommée `ReferenceComparison`, et
  `resultKey` et `filedEntries` sont partagés depuis `score/criteria.ts`.
- **Suite complète rouge sur 4 tests de `tests/runner/interrupted-measure.test.ts`.**
  Symptôme : « Outcome: invalid (stack-not-from-this-copy) ». Cause : j'ai
  modifié des fichiers suivis pendant que la suite tournait. Le contexte de
  construction est tout le dépôt, son empreinte a changé, et les mesures
  lancées par ces tests ont vu une pile qui ne venait plus de la copie.
  Résolution : la suite complète est relancée sur le commit final, sans
  toucher à l'arbre.
- **Un vrai effet de bord des portes, visible dans le profil.**
  `relay-untouched` ne sert aucun écran, et `absent-from-har` y réussit là où
  le legacy échoue : son critère sécurité est « mixte ». Le profil dit ce que
  disent les portes. La question de l'évaluabilité d'`absent-from-har` quand
  rien n'est chargé est notée en limite de la PR.

## Leçons

- **Chercher les vraies mesures dans les artefacts, pas seulement dans le
  dépôt.** La revue de conception a failli faire dériver des fixtures qui
  existaient déjà en vrai. Avant d'écrire « aucune mesure n'existe », il faut
  lister les artefacts de l'exécution.
- **Ne rien modifier dans le dépôt pendant `npm test`.** L'empreinte du
  contexte couvre tous les fichiers suivis, tests compris : quatre tests de
  mesure sont tombés pour cette seule raison.
- **Prouver le rouge avec les nouveaux tests sur l'ancien code seul.** Un
  premier `git stash` a retiré les tests en même temps que le code, et la
  « preuve » a tourné sur les anciens tests. Il faut mettre de côté le seul
  code (`git stash push score/`).
- **Comparer une empreinte, jamais un objet sérialisé.** Le contrôle « même
  étalonnage » acceptait deux absences égales. Une identité se prouve par
  une valeur présente.

## Vérifier soi-même

```sh
npm test -- tests/score
```

Observé sur un arbre identique à `b693b63` : `Test Files  2 passed (2)`,
`Tests  48 passed (48)`.

```sh
npm run typecheck
```

Observé sur le même arbre : aucune erreur (`tsc --noEmit` sans sortie).

```sh
npm test -- tests/gates/passed-rule.test.ts
```

Observé avant les corrections de revue, sur l'arbre de `429f9c9` : `Tests  9 passed (9)`.

```sh
gh run download 46787663351 -n measures-reference -D /tmp/m && \
  cmp /tmp/m/results/diagnostic/20261202T013806Z-4658b8a-conforming-candidates-relay-untouched/measure.json \
      tests/fixtures/ci46787663351/results/diagnostic/20261202T013806Z-4658b8a-conforming-candidates-relay-untouched/measure.json
```

Observé le 2026-12-02 : aucune différence, pour les sept fichiers copiés.

## Pour aller plus loin

- #198 (S2, pièges) : la correspondance piège → résultats, construite sur ce
  profil.
- #199 (S3, relevés déterministes) : la comparaison HAR et les ensembles axe
  remplaceront `pending-threshold` pour `business-values` et la comparaison
  d'issue des `axe/*`.
- #200 (S4, campagne) : le fichier de campagne, et de vraies mesures de
  candidats défectueux à la place des variantes.
- Limite : `absent-from-har` réussit sur un candidat qui ne charge rien.
