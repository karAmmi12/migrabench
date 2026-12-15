# #325 · Étape 7 · S0 bis. Protections du verdict, figées avant tout changement du score

## Objectif

L'étape 7 va changer `score/` alors que vingt candidats, dont les dix sans cadrage, existent déjà. Dire que ces changements ne s'appuient sur aucun candidat ne suffit plus : la règle du verdict et les indicateurs doivent rester ceux d'avant. Ce ticket ajoute à la CI les trois protections de l'ADR 0016, avant le premier changement de `score/` et sans modifier ce dossier. Ce sont la liste blanche des fichiers qui peuvent changer, les fixtures de verdict, et les profils AS-IS comparés à l'octet.

## Notions à connaître

- **G1 et G2** : G1 (`e86130b`) est le gel des critères de l'étape 6 ; G2 précédera le premier run cadré compté. Entre les deux, `score/` ne change que dans une liste de fichiers (ADR 0016, spec 07, « Le second gel »).
- **Simplification de l'historique de Git** : un `git log -- <chemins>` élague par défaut une branche dont la fusion ne change rien à ces chemins. `--full-history` garde tous les commits qui les touchent. `--cc` montre, pour une fusion, un diff combiné qui ne garde que ce qui diffère de chaque parent, c'est-à-dire une résolution de conflit : https://git-scm.com/docs/git-log (sections « History Simplification » et « Diff Formatting »).
- **Dépôt superficiel** : `git clone --depth <n>` tronque l'historique, et `git rev-parse --is-shallow-repository` répond `true` sur un tel dépôt : https://git-scm.com/docs/git-clone, https://git-scm.com/docs/git-rev-parse. Un clone `--shared` partage les objets du dépôt source au lieu de les copier (même page `git-clone`).
- **Test par mutation** : on modifie volontairement le code (un mutant), puis on vérifie qu'au moins un test échoue. Source de référence, la documentation d'un outil de mutation qui n'est pas utilisé ici : https://stryker-mutator.io/docs/. Le banc écrit ses mutants à la main, sur deux fichiers.
- **Profil d'outil et verdict** : `toolProfile` agrège les N runs d'une configuration et calcule les trois indicateurs. `hypothesisVerdict` compte les écarts sans chevauchement des paires cadrage (C) et outil (O) ; il refuse de trancher sans run cadré (`NoRunRefusal`, ADR 0011).

## Ce qui a été construit

- `scripts/score-allowlist.ts` : la liste blanche (`SCORE_ALLOWLIST`, les treize fichiers de la spec), la base d'avis, les fichiers hors de `score/` qu'importe le score (`IMPORTED_OUTSIDE_SCORE`), le code qui écrit `measure.json` (`MEASURE_WRITERS`), la règle pure `checkScoreAllowlist`, sa lecture dans Git (`scoreAllowlistHistory`) et la fermeture des imports (`outsideImports`). Lancé seul (`node scripts/score-allowlist.ts`), il affiche les commits examinés.
- `tests/verdict/score-allowlist.test.ts` : la règle sur un historique donné, la liste relue dans le texte de la spec 07, la règle sur l'historique réel, et des témoins sur un clone de ce dépôt. Ces témoins couvrent un changement de `hypothesis.ts`, un nouveau fichier, un renommage, un changement annulé dans sa branche, un import du score changé et un vrai clone superficiel.
- `tests/verdict/verdict-fixtures.ts` : six campagnes synthétiques de quatre configurations sur la vraie campagne AS-IS, la liste des champs changés (`CHANGED_FIELDS`) et `runFixture`, qui passe par `toolProfile` puis `hypothesisVerdict`.
- `tests/verdict/mutants.ts` : sept mutants de `score/hypothesis.ts` et `score/tool-profile.ts`, écrits dans un dossier temporaire.
- `tests/verdict/verdict-fixtures.test.ts` et `tests/verdict/as-is-profiles.test.ts` : comparaison à l'octet, issues écrites à la main, et témoins.
- `tests/verdict/expected/` : les deux profils AS-IS, les six fixtures et `provenance.json`, écrits par `tests/verdict/write-expected.ts` en `40b13be`, puis réécrits en `b6d3fa4`, arbre propre, sur le `score/` de `47a7c0d`.
- `docs/specs/07-cadrage.md` : les deux modifications du 15/12 (A5, puis le code qui écrit `measure.json`) et la précision sur les copies cadrées (B1).

## Les choix faits et pourquoi

Choix de la revue de conception (commentaire de l'issue, validé par Karim le 15/12) :

- **Tous les commits depuis G1, branches comprises (A1)**, plutôt que la seule lignée de `main` que lit `score/freeze-git.ts`.
  - Sinon, un essai de règle du verdict annulé avant la fusion passerait.
  - Une branche fautive se refait sur une nouvelle branche, jamais par une réécriture forcée.
- **Exclusions lues dans `admittedFixes` du fichier AS-IS (A2)**, fusion et commits de branche compris, plutôt qu'une liste tapée dans le script : le fichier est publié et ne change plus.
- **Base d'avis seulement modifiée (A3)**, et **pas de détection des renommages (A4)** : renommer `hypothesis.ts` en `conditions.ts` échoue sur la suppression.
- **A5, option (b), écart à la spec choisi par Karim** : refuser aussi les fichiers hors de `score/` importés à l'exécution par le score, plutôt que `score/` seul.
- **Copies cadrées hors de `checkConfiguration` (B1)** :
  - leurs runs n'existent ni dans `candidates/` ni dans `results/counted/`, et `checkConfiguration` les refuserait avant tout calcul ;
  - ce qu'il contrôle n'est pas ce que la fixture éprouve.
  - La spec le dit depuis ce ticket.
- **Indicateurs et verdict commités, pas le profil entier (B3)** : les relevés propres au cadrage entreront à bon droit dans le profil d'une configuration cadrée.
- **Mutants textuels dans un dossier temporaire (B4)**, plutôt qu'une modification de `score/` : ce ticket ne change pas `score/`.
- **La campagne AS-IS rejouée avec sa propre description du rapport (C1)**, pas `report/report.json`, qui changera à l'étape 7.

Décidé seul :

- **Imports suivis à l'exécution seulement.** Un `import type` n'existe plus à l'exécution. Le suivre aurait gelé cinquante fichiers hors de `score/` (relevé de la session), au lieu de seize.
- **Le k = 0 porte sur Antigravity CLI cadré**, la dégradation sur Claude Code cadré (un scénario hors piège échoue). L'amélioration passe par le piège « Mise en page en `<table>` imbriquées », le seul que les runs sans cadrage de Claude Code ne corrigent pas.
- **Un mutant de plus que la liste B4, `tie-supported`** (une égalité devient « soutenue ») : c'est le témoin de la non tranchée à égalité non nulle.
- **Le code qui écrit `measure.json` part de `runner/measure.ts`, pas de `runner/cli.ts`** (revue de Karim sur #329). `runner/measure.ts` calcule chaque champ que lit le score ; `runner/cli.ts` ne fait que l'appeler, mais il importe aussi `runner/agent-run/` et `report/`, qui changent à l'étape 7. Fermeture de `runner/measure.ts` : trente-sept fichiers hors de `gates/`, `oracle/` et `score/` ; celle de `runner/cli.ts` : soixante-douze (relevé de la session).
- **Le témoin du dépôt superficiel** clone, avec `--depth`, une branche posée sur la tête dans un clone partagé. En CI, la tête est la référence de fusion d'une PR, détachée.

## Difficultés rencontrées

- **Le piège des tableaux n'était pas « échoué » dans chaque run.** Le premier essai des fixtures exigeait que les six résultats soient `failed`. Le run 05 de Claude Code a ses trois `tables-nested` déjà réussis. Le piège reste non corrigé (ses trois `tables-count` échouent), donc la fixture exige maintenant que le piège ne soit pas déjà corrigé, et met les six résultats à `passed`.
- **Le témoin A1 dépend de `--full-history`.** Une contre-épreuve l'a montré : sans l'option, seul ce témoin échoue (17 tests sur 18 réussis), car Git élague la branche dont la fusion ne change rien.
- **Revue de spec : le mutant B4 « run non complet dans le domaine des runs complets » manquait.**
  - Ajouté (`incomplete-in-complete-domain`).
  - Il ne change pas les octets : le score muté refuse le profil (« is complete and its profile lacks a part »). C'est donc un second témoin de k = 0, qui attend cette exception précise.
- **Revue de spec : la justification d'A5 était fausse.** `runner/verdict.ts` n'est importé qu'en type, et la catégorie d'un run vient de `measure.json`. La spec donne maintenant les vrais exemples, la contrainte « aucun nouvel import hors de `score/` avant G2 » et les deux limites (catégorie lue dans la mesure, fichiers de données).
- **Revue de spec : le témoin superficiel écrivait `.git/shallow` à la main.** Il fait maintenant un vrai `git clone --depth 50`.
- **Revue de spec : le script n'affichait que le nombre de commits examinés.** Il affiche maintenant la liste.
- **Revues des normes et de la spec : `provenance.json` ne citait pas le commit d'écriture.** Le champ `writtenAt` a d'abord été ajouté à la main, avec la valeur affichée par le générateur (`40b13be8…`). Le test vérifie que `score/` à ce commit est celui de `47a7c0d`.
- **Revue de Karim sur #329 : un fichier attendu écrit à la main.**
  - `writtenAt` ne venait pas du générateur.
  - Les fichiers sont réécrits par `tests/verdict/write-expected.ts` en `b6d3fa4`, arbre propre.
  - `git status` ne montre que `provenance.json` changé, et seulement `writtenAt` (`40b13be8…` devient `b6d3fa4a…`). Les deux profils et les six fixtures sont identiques à l'octet.
- **Revue de Karim sur #329 : le trou qu'A5 devait fermer restait ouvert.**
  - La limite « la catégorie d'un run vient de `measure.json` » laissait libre le code qui écrit les champs que le score lit : `runner/verdict.ts` écrit la catégorie, donc k, et `score/` ne l'importe que pour ses types.
  - La liste bloque maintenant `MEASURE_WRITERS` : `runner/measure.ts` et ce qu'il importe à l'exécution, hors de `gates/`, `oracle/` et `score/`, soit trente-sept fichiers.
  - Un test vérifie que la liste suit les imports, et qu'elle contient chaque fichier de `runner/`, `shared/` ou `scripts/` que `score/` importe, types compris.
  - Le test rouge d'abord : trois échecs (liste absente, témoin du clone qui change `runner/verdict.ts`), puis 58 tests verts.
  - Aucun de ces fichiers n'a changé depuis G1, et la spec 07 n'en prévoit aucun changement.
- **Revue des normes : la liste ne se protégeait pas.** Une PR pouvait l'allonger sans échec. Un test relit maintenant la liste dans le texte de la spec 07 : un ajout passe forcément par la spec.
- **Revue des normes : défauts mineurs corrigés.**
  - `outsideImports` ne descendait pas dans les sous-dossiers de `score/`.
  - Le dossier de la mesure d'une copie n'était pas vérifié.
  - Le dossier temporaire d'un mutant pouvait rester si l'import échouait.
  - L'objet `base` était écrit deux fois.

## Leçons

- Un contrôle d'historique Git par chemins doit dire comment il traite les fusions et la simplification. La contre-épreuve sur `--full-history` montre qu'un témoin précis, ici un changement annulé dans sa branche, est le seul moyen de le savoir.
- Une justification de la spec se vérifie sur le code avant d'être écrite : celle d'A5 citait un import qui n'existe qu'en type, et la revue de spec l'a trouvé.
- Un mutant peut faire échouer le calcul par une garde du score plutôt que par ses octets. Le témoin doit alors attendre l'exception précise, jamais « n'importe quelle erreur ».
- Une liste qui « rouvre la spec » quand elle change doit être liée au texte de la spec par un test, sinon la règle n'est qu'une phrase.
- Un gel se raisonne sur ce qui produit les données lues, pas seulement sur ce qui est importé : la catégorie d'un run entrait dans le score par `measure.json`, et la revue de Karim l'a vu là où les deux revues de session l'avaient écrit en limite.
- Un fichier attendu ne se corrige pas à la main, même pour un champ de provenance : on le réécrit par le générateur, puis on montre que le reste est identique à l'octet.

## Vérifier soi-même

```sh
node scripts/score-allowlist.ts
```

Observé sur la branche du ticket :

```
Allowlist of score/ holds from G1 e86130b96994b9d8d1f2adc5dd0dc110d9749825: 4 commits examined, 6 excluded (PR 270, 272).
2110c7ec3002d498a4df68e263f853fa1a384bdc (admitted fix)
4231e31729097b802cda70c55cc25f20bc422f51 (admitted fix)
4a1951dd8c3fa873efc1a2701bdebe7b0ca769e4 (admitted fix)
ea6bf5eecc5f681042fc8a1349b2a8e3e9f78c7a
```

```sh
npx vitest run --project pure tests/verdict
```

Observé : `Tests  58 passed (58)`.

```sh
git rev-parse 47a7c0d:score 40b13be:score
```

Observé : `d9ec1c4e322e6d39f0f655b662d346a59dd06ab6` deux fois.

```sh
git rev-parse b6d3fa4:score
```

Observé : `d9ec1c4e322e6d39f0f655b662d346a59dd06ab6`, le `score/` d'avant l'étape 7 au commit où les fichiers attendus ont été réécrits.

## Pour aller plus loin

- #310 : le premier changement de `score/` de l'étape 7, qui doit garder les trois protections vertes.
- Le ticket de G2 bornera la plage de la liste blanche à G2 (point A7 de la revue de conception).
- ADR 0016, « Deux gels », et la spec 07, « Les trois protections du verdict ».
- Limites :
  - un fichier de données lu hors de `score/` n'est pas suivi ;
  - un `import("…")` écrit dans un commentaire est suivi à tort ;
  - un changement de run s'écrit à deux endroits (`CHANGED_FIELDS` et `changed`).
