# #199 · Étape 5 · S3. Relevés déterministes : HAR et axe

## Objectif

Le profil d'un run (#197) comparait la comparaison HAR comme un relevé en
attente de seuil, sans effet sur l'état, et les quatre gravités d'axe sur leur
seule issue (`passed` ou `failed`). Un candidat qui cache ses corps de
réponse n'était donc pas pire. Un candidat qui corrige une règle d'axe du
legacy et en introduit une autre de même gravité paraissait « égal ». Le
ticket donne aux deux relevés leur comparaison au legacy : deux compteurs HAR
jugent, les autres sont « à interpréter », et l'axe se compare en ensembles
de couples (règle, écran) par gravité (ADR 0011).

## Notions à connaître

- **Comparaison HAR** : la porte compare les valeurs métier que le navigateur
  envoie au candidat pendant l'oracle à celles qu'il envoie au legacy
  (`gates/expected-payloads.json`, tiré d'une exécution sur le legacy). Elle
  relève dix compteurs, dont `unreadBodies` (corps que le HAR ne permet pas
  de lire) et `extraDatasetOnWrites` (valeurs du jeu de données envoyées en
  trop sur les écritures). Source : en-tête de `gates/har-comparison.ts`, et
  ADR 0002 (`docs/adr/0002-perimetre-du-candidat.md`, comparaison sur des valeurs, jamais sur des noms de champs).
- **Résultat relevé, résultat jugé** : un résultat relevé porte des valeurs
  sans jugement, un résultat jugé une issue `passed` ou `failed`. Seule
  `gateResultPassed` dit qu'un résultat a réussi. Source : ADR 0008
  (`docs/adr/0008-resultats-des-portes.md`) et `gates/result.ts`.
- **Gravité d'une violation axe** : axe-core donne à chaque violation un
  impact (`minor`, `moderate`, `serious`, `critical`) ; une règle reçoit
  l'impact le plus fort des vérifications qui échouent. Les nœuds
  `incomplete` sont ceux qu'axe n'a pu déclarer ni réussis ni en échec, à
  revoir à la main. Source : documentation officielle d'axe-core,
  [API.md, « Results Object »](https://github.com/dequelabs/axe-core/blob/develop/doc/API.md#results-object).
- **Constats tronqués** : une porte garde au plus 50 constats
  (`FINDINGS_LIMIT`) ; `findingsTotal` dit combien il y en avait. Source :
  `gates/result.ts`.
- **Comparaison au legacy de la même campagne** : un candidat se compare à la
  mesure du candidat de référence au même commit du banc et au même
  étalonnage. Source : ADR 0011 (`docs/adr/0011-profil-compare-au-legacy.md`).

## Ce qui a été construit

- `score/readings.ts` : les relevés déterministes.
  - `harComparison` rend une ligne par compteur HAR et les défauts introduits :
    - `unreadBodies` et `extraDatasetOnWrites` sont « égal » ou « pire » ;
    - les huit autres compteurs sont « à interpréter » ;
    - une référence qui ne donne pas 0 aux deux compteurs qui jugent est
      refusée.
  - `axeComparison` rend, pour une gravité, la ligne des couples corrigés,
    introduits et gardés, avec les défauts introduits, un par couple nouveau.
- `score/criteria.ts` : deux nouvelles sortes de comparaison dans la table.
  `har-counters` remplace `pending-threshold` pour `business-values`, et
  `axe-couples` remplace `compared` pour `axe/*`.
- `score/profile.ts` : `compareToReference` passe ces deux sortes à
  `score/readings.ts`. Un critère compte une ligne « mixte » à la fois en
  meilleur et en pire. Le format devient `run-profile/3`.
- `tests/score/readings.test.ts` : les témoins de l'issue et les dix points de
  la revue de conception.
- `tests/fixtures/local-a841fed/` : quatre vraies mesures locales de #133
  (legacy, `har-full-dossier`, `har-blob`, candidat d'essai), avec leur
  `PROVENANCE.md` ; `tests/real-fixtures.ts` les nomme
  (`READING_MEASURES`).
- `tests/score/profile.test.ts` : le format `run-profile/3` et le nouveau
  comportement d'un axe non évaluable.

## Les choix faits et pourquoi

Les dix points viennent de la revue de conception publiée dans l'issue, validée
par Karim le 02/12 sans modification.

- **Vérification préalable : les constats d'axe suffisent.** Sur les 41
  `measure.json` qui portent `axe/*`, aucun n'est tronqué (au plus 3 sur 3).
  Les bruts cités dans `raw` (`axe-<écran>.json`) ne sont pas versionnés :
  un dossier de mesure ne garde que `measure.json` et `oracle.json`. Écarté :
  le repli par les bruts, impossible pour une fonction pure du score.
- **HAR non évaluable ou en erreur : pire** (point 1). Les deux compteurs qui
  jugent sont « pire », avec un défaut introduit, sans valeur. Écarté : un 0
  supposé, qui donnerait « égal » à un candidat qui empêche la comparaison.
- **Référence HAR à 0, sinon refusée** (point 2). Le legacy vaut 0 par
  construction. Écarté : « référence non évaluable », qui laisserait le
  candidat sans jugement.
- **Compteur HAR pire = défaut introduit, hors bandeau** (point 3). Il n'est
  pas sur la liste des bloquants de l'ADR 0011.
- **`extraDatasetOnWrites` juge, même pour un candidat REST** (point 4). Un
  statut ou une date envoyés à l'écriture le rendent « pire ». La valeur est
  citée dans les constats, et la limite est écrite. L'assouplir aurait été un
  écart à la spec.
- **`foreignOrigins` à interpréter** (point 5), comme le dit la spec.
- **Axe non évaluable : pire, aucun couple crédité** (point 6). Écarté :
  comparer les seuls écrans atteints, ce qui permettrait de cacher un écran à
  axe et d'obtenir « meilleur » ailleurs.
- **Axe de la référence non évaluable : hors comparaison** (point 7), règle
  de #197, point 3.
- **Gravités comparées une à une** (point 8) : un couple qui passe de
  `serious` à `moderate` est corrigé à l'une, introduit à l'autre, donc
  « mixte ». Écarté : un couple « adouci », qui aurait été un écart à l'ADR.
- **Constats tronqués** (point 9). Chez le candidat, aucun couple n'est
  crédité « corrigé », parce que la partie coupée peut le contenir. Pour la
  référence, une liste tronquée est une `ScoreError`.
- **`incomplete` à interpréter** (point 10) : la ligne d'axe porte
  `toInterpret`, la liste de ses valeurs `incomplete`. Elles n'agissent pas
  sur l'état ; la limite est écrite.
- **Décidé seul : une ligne par compteur HAR et par gravité d'axe**, au
  format `run-profile/3`. Un compteur se désigne par `{ gate, name, counter }`.
- **Décidé seul : les témoins viennent des mesures `a841fed`**, et non du
  legacy `f49534b` annoncé dans la revue de conception. Ce sont les seules qui
  réunissent le legacy, deux candidats défectueux de la comparaison HAR et le
  candidat d'essai au même commit et au même étalonnage. La revue de spec l'a
  relevé.
- **Décidé seul : variantes signalées** pour ce qu'aucune vraie mesure ne
  présente : jeton anti-CSRF, règle corrigée et règle introduite, changement
  de gravité, constats tronqués, comparaison HAR non évaluable. L'en-tête du
  fichier de test les annonce (accord de Karim sur #199).

## Difficultés rencontrées

- **Tests impossibles à lancer hors de `npm test`.** `npx vitest run` s'arrête
  dans la configuration globale : Vitest refuse de tourner sans le verrou du
  banc tenu par `npm test` (#163). Résolution : `npm test -- tests/score/`.
- **Verrou du banc tenu par une autre session**, qui enchaînait des mesures,
  puis `stack-up`, puis la suite complète (`refused-lock`). Pour prouver le
  rouge sans toucher à l'arbre pendant l'attente, les tests ont été committés
  seuls (6a2f47d), puis l'implémentation (fa96e1c). Un script en arrière-plan
  a attendu le verrou, a lancé les tests sur 6a2f47d (rouge), puis sur fa96e1c
  (vert).
- **Un test de #197 changé par le point 6.** Le relais intact, qui ne sert
  aucun écran, rendait seulement `axe/minor` et `axe/moderate` pires : chez
  le legacy, `critical` et `serious` échouent aussi. Avec les couples, les
  quatre gravités sont pires. L'attente du test suit la décision validée.
- **Revue des normes : variante `errored` sans `error`.** Le test mettait
  l'issue à `errored` sans le champ `error`, alors que `errored()` le pose
  toujours. Le banc ne produit jamais cette forme. Corrigé : la variante
  porte une erreur réaliste (étape `on-candidate`, cause `exception`), et le
  test vérifie que le défaut introduit la recopie. Une première version
  écrivait l'étape `after-candidate`, qui n'existe pas : le typage ne l'a pas
  vue, à cause d'`Object.assign`. Elle a été rattrapée en relisant
  `GateErrorStage`.
- **Revue des normes : type de défaut en double.** `ResultDefect` de
  `score/readings.ts` avait la forme du premier membre d'`IntroducedDefect`.
  Corrigé : `IntroducedDefect` le réutilise.
- **Revue des normes : troncature HAR sans test.** Seule son absence était
  vérifiée. Ajouté : une variante de `har-blob` dont les constats sont
  tronqués montre `truncatedFindings` dans le défaut introduit.
- **Revue des normes : nom obscur.** L'interface `Measured`, qui ne porte que
  `measureId`, est renommée `MeasureRef`.
- **Revue de spec : `incomplete` sans mention.** Le point 10 demandait
  d'afficher `incomplete` « à interpréter », et la ligne d'axe ne le
  marquait pas. Corrigé : `toInterpret`, testé sur la vraie mesure du legacy.
- **Revue de spec : constats de `extraDatasetOnWrites`.** La porte range sous
  `on: "all"` une valeur envoyée en lecture et en écriture. Les constats ne
  séparent donc pas les écritures des lectures, et le défaut cite tous ceux du
  jeu de données (18 constats `on: "all"` sur `har-full-dossier`). Corrigé
  par une limite écrite dans `score/readings.ts`. Le compteur, lui, ne compte
  que les écritures.

## Leçons

- **Committer les tests seuls avant l'implémentation** quand le banc est
  occupé : le rouge se prouve plus tard, sur un commit, sans arbre modifié.
  C'est ce qui a permis d'attendre le verrou sans perdre la preuve.
- **Avant de proposer un repli, vérifier qu'il existe.** La spec prévoyait de
  passer par les bruts d'axe, mais ils ne sont pas versionnés. On l'a vu en
  listant un dossier de mesure, avant la revue de conception.
- **`Object.assign` sur une variante échappe au typage.** Il faut écrire la
  variante avec le type du banc (ici `GateError`), ou relire le type à la
  main : `after-candidate` est passé `tsc`.
- **Les constats d'une porte ne disent pas toujours ce que dit son
  compteur.** Avant de citer des constats comme cause d'un compteur, lire
  comment la porte les construit (`gaps` dans `gates/har-comparison.ts`).

## Vérifier soi-même

- Les tests du score, rouges sans `score/readings.ts` :

  ```sh
  git checkout 6a2f47d && npm test -- tests/score/
  ```

  Observé à 6a2f47d, arbre propre :
  `Cannot find module '../../score/readings.ts'`, puis
  `Tests  2 failed | 74 passed (76)` (format `run-profile/2`, axe non
  évaluable).

- Les mêmes tests avec l'implémentation :

  ```sh
  git checkout fa96e1c && npm test -- tests/score/
  ```

  Observé à fa96e1c, arbre propre : `Test Files  4 passed (4)`,
  `Tests  96 passed (96)`.

- Les compteurs des mesures copiées :

  ```sh
  node -e 'const m=require("./tests/fixtures/local-a841fed/results/diagnostic/20261201T233349Z-a841fed-defective-candidates-har-blob/measure.json");console.log(m.gates.find(g=>g.gate==="har-comparison").values.unreadBodies)'
  ```

  Observé : `41`.

## Pour aller plus loin

- #200 (S4) : la campagne et les relevés bruités. Les cinq mesures de
  référence vérifieront le déterminisme des compteurs HAR et des couples axe ;
  un couple qui varie sera écarté et listé.
- Limite : une violation qu'axe classe « incomplete » paraît corrigée. Seule
  la mention `toInterpret` la signale.
- Limite : les constats de la comparaison HAR ne séparent pas lectures et
  écritures. Les distinguer demanderait de changer la porte (`on: "all"`), ce
  qui relance le job « Mesures ».
- ADR 0011, « Comparaison HAR » et « Axe ».
