# #325 · Étape 7 · S0 bis. Protections du verdict, figées avant tout changement du score

## Objectif

L'étape 7 va changer `score/` alors que vingt candidats, dont les dix sans cadrage, existent déjà. Dire que ces changements ne s'appuient sur aucun candidat ne suffit plus : la règle du verdict et les indicateurs doivent rester ceux d'avant. Ce ticket ajoute à la CI les trois protections de l'ADR 0016, avant le premier changement de `score/` et sans modifier ce dossier. Ce sont la liste blanche des fichiers qui peuvent changer, les fixtures de verdict, et les profils AS-IS comparés à l'octet.

## Notions à connaître

- **G1 et G2** : G1 (`e86130b`) est le gel des critères de l'étape 6 ; G2 précédera le premier run cadré compté. Entre les deux, `score/` ne change que dans une liste de fichiers (ADR 0016, spec 07, « Le second gel »).
- **Simplification de l'historique de Git** : un `git log -- <chemins>` élague par défaut une branche dont la fusion ne change rien à ces chemins. `--full-history` garde tous les commits qui les touchent. `--cc` montre, pour une fusion, un diff combiné qui ne garde que ce qui diffère de chaque parent, c'est-à-dire une résolution de conflit : https://git-scm.com/docs/git-log (sections « History Simplification » et « Diff Formatting »).
- **Dépôt superficiel** : `git clone --depth <n>` tronque l'historique, et `git rev-parse --is-shallow-repository` répond `true` sur un tel dépôt : https://git-scm.com/docs/git-clone, https://git-scm.com/docs/git-rev-parse. Un clone `--shared` partage les objets du dépôt source au lieu de les copier (même page `git-clone`).
- **`git log -m`** : pour une fusion, un diff par parent, au lieu du diff combiné de `--cc`, qui tait un chemin identique à l'un des parents : https://git-scm.com/docs/git-log (section « Diff Formatting »).
- **Arbre syntaxique de TypeScript 7** : TypeScript 7 n'a plus `createSourceFile` ; son API passe par `typescript/unstable/sync`, qui lance le compilateur natif et rend les fichiers d'un projet `tsconfig.json` sous forme d'arbre. Source de référence : les déclarations du paquet installé (`node_modules/typescript/dist/api/sync/api.d.ts`, `dist/ast/ast.generated.d.ts`), version 7.0.2, l'API étant marquée instable.
- **`package-lock.json`** : sa clé `packages` associe à chaque dossier de paquet (`""` pour la racine, sinon le chemin relatif, comme `node_modules/a/node_modules/b`) sa version, sa provenance, son empreinte et ses dépendances : https://docs.npmjs.com/cli/v11/configuring-npm/package-lock-json. La page ne liste pas `peerDependencies`, que le fichier du dépôt porte pourtant (relevé sur `@axe-core/playwright`).
- **Test par mutation** : on modifie volontairement le code (un mutant), puis on vérifie qu'au moins un test échoue. Source de référence, la documentation d'un outil de mutation qui n'est pas utilisé ici : https://stryker-mutator.io/docs/. Le banc écrit ses mutants à la main, sur deux fichiers.
- **Profil d'outil et verdict** : `toolProfile` agrège les N runs d'une configuration et calcule les trois indicateurs. `hypothesisVerdict` compte les écarts sans chevauchement des paires cadrage (C) et outil (O) ; il refuse de trancher sans run cadré (`NoRunRefusal`, ADR 0011).

## Ce qui a été construit

- `scripts/score-allowlist.ts` contient :
  - la liste blanche (`SCORE_ALLOWLIST`, les treize fichiers de la spec) et les deux bases d'avis ;
  - les chemins surveillés entiers (`WATCHED_PATHS`) et les fichiers qu'ils importent (`WATCHED_IMPORTS`) ;
  - les paquets de mesure (`MEASURE_PACKAGES`), dont les entrées de `package-lock.json` sont lues par `lockEntries` ;
  - les corrections admises, épinglées (`ADMITTED_FIXES`), la branche de #296 (`BEFORE_AS_IS_CAMPAIGN`) et les versions épinglées (`PINNED_VERSIONS`) ;
  - la règle pure `checkScoreAllowlist` et sa lecture dans Git (`scoreAllowlistHistory`, `-m`).

  Lancé seul (`node scripts/score-allowlist.ts`), il affiche les commits examinés.
- `scripts/runtime-imports.ts` : la fermeture des imports à l'exécution, lue sur l'arbre syntaxique de TypeScript, avec les paquets importés et les formes refusées.
- `runner/measure-command.ts` : le chemin de mesure, sorti tel quel de `runner/cli.ts`.
- `scripts/measure-branch.ts` : l'empreinte de la seule branche measure de `runner/cli.ts`, lue sur l'arbre syntaxique. C'est la version de `runner/cli.ts` que lit la liste blanche. Lancé seul, il affiche l'empreinte de la tête.
- `tests/verdict/measure-branch.test.ts` : l'empreinte épinglée à la tête, inchangée hors de la branche, changée par la branche, ses options ou son import, invalide à G1.
- `tests/verdict/score-allowlist.test.ts` : la règle sur un historique donné, la liste relue dans le texte de la spec 07, la règle sur l'historique réel, et des témoins sur un clone de ce dépôt. Ces témoins couvrent un changement de `hypothesis.ts`, un nouveau fichier, un renommage, un changement annulé dans sa branche, un import du score changé et un vrai clone superficiel. Depuis la relecture Gemini, ils couvrent aussi une fusion qui restaure une version d'avant G1, chaque chemin surveillé et une version de paquet de mesure.
- `tests/verdict/runtime-imports.test.ts` : les listes du script égales à la fermeture à la tête, et la lecture de chaque forme d'import sur un petit projet.
- `tests/verdict/verdict-fixtures.ts` : neuf campagnes synthétiques de quatre configurations sur la vraie campagne AS-IS, la liste des champs changés (`CHANGED_FIELDS`) et `runFixture`, qui passe par `toolProfile` puis `hypothesisVerdict`.
- `tests/verdict/mutants.ts` : dix mutants de `score/hypothesis.ts` et `score/tool-profile.ts`, écrits dans un dossier temporaire.
- `tests/verdict/verdict-fixtures.test.ts` et `tests/verdict/as-is-profiles.test.ts` : comparaison à l'octet, issues écrites à la main, témoins, et passage de chaque fixture par `reportModel`.
- `tests/verdict/expected/` : les deux profils AS-IS, les six fixtures et `provenance.json`, écrits par `tests/verdict/write-expected.ts` en `40b13be`, puis réécrits en `b6d3fa4`, arbre propre, sur le `score/` de `47a7c0d`.
- `docs/specs/07-cadrage.md` contient :
  - les deux modifications du 15/12 (A5, puis le code qui écrit `measure.json`) ;
  - la précision sur les copies cadrées (B1) ;
  - les modifications du 16/12 : le modèle de menace, puis les chemins, les fusions, les imports, les paquets et les fixtures de la relecture Gemini.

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
- **Les versions légitimes d'une fusion sont celles des ancres les plus récentes qu'elle contient** (G1, #270, #272, #296). J'ai écarté la version de G1 seule : une fusion de `main` dans une branche, faite après #272, aurait échoué à tort.
- **Un commit ordinaire ne revient jamais à une version légitime.** Revenir à la version de G1 d'un fichier que #272 a corrigé défait une correction admise.
- **#296 exclu pour ses seuls chemins de mesure**, après contrôle qu'il précède `fcd6236`. Surveiller `measures.yml` depuis G1 aurait refusé l'historique réel, alors que la campagne AS-IS a mesuré avec ce workflow.
- **`runner/measure-command.ts` épinglé par l'empreinte Git de son contenu**, pas par un commit. Un squash change le commit, pas le contenu.
- **`scripts/run-measure-case.ts` est une racine des imports** : c'est lui que lance `measures.yml` pour une mesure comptée d'un run.
- **Seul `createRequire` est refusé, pas `require`.** Un module ES n'a pas de `require` global. Refuser l'identifiant aurait refusé la fonction locale `require` de `scripts/counted-provenance.ts` (relevé de la session).
- **Les `createRequire` de `gates/` et `oracle/` sont listés (`KNOWN_REFUSALS`), pas refusés.** Ils sont là avant G1, dans des dossiers gelés, et ils résolvent des paquets surveillés.
- **Un import dont seuls certains noms sont des types reste suivi** : `verbatimModuleSyntax` le garde comme `import {} from`.
- **La branche measure de `runner/cli.ts` est gardée par une empreinte de son seul code**, plutôt que par une vérification que `cli.ts` « ne fait que transmettre » ses arguments. L'empreinte couvre l'import de `runMeasureCommand`, les trois options de `parseArgs` et les instructions depuis le garde `"measure"` jusqu'à la fin du fichier. Les instructions de premier niveau se repèrent sans ambiguïté, alors que « ne fait que transmettre » demanderait d'interpréter le code. La ligne `parseArgs` entière n'y est pas : #330 y ajoute une option.
- **Le texte `"measure"` ou `runMeasureCommand` ailleurs dans `cli.ts` rend l'empreinte invalide.** Une branche placée plus haut qui prendrait la commande se voit, même si la branche finale ne change pas.
- **L'empreinte se lit dans un système de fichiers virtuel de TypeScript** (`createVirtualFileSystem`), car le contrôle lit chaque version de `cli.ts` dans Git, pas sur le disque.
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

- **Relecture Gemini de #329, point 1 : `--cc` ne voyait pas une fusion identique à l'un de ses parents.** Une branche partie avant G1, fusionnée en gardant sa version de `score/hypothesis.ts`, passait. La fusion se compare maintenant à chaque parent (`-m`) ; sa version doit être celle des dernières ancres qu'elle contient. Le témoin sur un clone était rouge sur l'ancien script.
- **Relecture Gemini, point 2 : `gates/`, `oracle/`, le legacy et le kit AS-IS n'étaient surveillés que par leurs fichiers importés.** Ils sont surveillés entiers. `gates/tools/osv/db.json` rejoint la base d'avis Maven, permise si elle est modifiée.
- **Relecture Gemini, point 3 : la fermeture des imports se lisait par expression régulière.**
  - Contre-épreuve de la session : l'ancienne expression ne suivait ni un import multiligne en guillemets simples ni `import(\`…\`)`, et ne refusait rien.
  - L'arbre syntaxique de TypeScript la remplace.
  - L'exception `runner/agents/` et `runner/agent-run/` est retirée : aucun fichier surveillé ne les importe.
- **Relecture Gemini, point 4 : le chemin de mesure n'était pas surveillé.**
  - Sont surveillés maintenant `runner/schemas/`, `fixtures/users.json`, `fixtures/runtime-image/`, `docker-compose.yml`, `measures.yml`, les entrées de `package-lock.json` des sept paquets de mesure et `runner/measure-command.ts`, sorti de `runner/cli.ts`.
  - `report/` reste libre, mais chaque fixture passe par `reportModel`.
  - Rouge sur l'ancien script : onze témoins échouaient, un par chemin.
- **Relecture Gemini, point 5 : le témoin du renommage aurait cassé à l'étape 7.** `git mv` vers `score/conditions.ts` échouerait quand ce fichier existera. Il passe maintenant par `git mv -f`.
- **Relecture Gemini, point 6 : trois cas du calcul n'avaient pas de fixture.** Ce sont la perte de fidélité, 0 < k < N et l'arrêt compté. Trois fixtures s'ajoutent (`fidelity-loss`, `k-partial`, `counted-stop`), chacune avec un mutant pour témoin. L'arrêt compté vient d'un vrai relevé d'interruption, dont l'empreinte du journal est contrôlée.
- **Relecture Gemini, point 7 : les fixtures lisaient tout `candidates/`.** Un run cadré versionné à l'étape 7 serait devenu un orphelin, et la règle aurait refusé les fixtures. `facts.candidates` est borné aux runs de la fixture. Les six fichiers attendus d'avant restent identiques à l'octet.
- **Relecture Gemini, point 8 : le témoin AS-IS changeait un octet du fichier attendu, pas le calcul, et son commentaire le décrivait mal.** Il fausse maintenant le calcul (mutant `kept-not-counted`) et vérifie que le profil de Claude Code ne compare plus.
- **Relecture ciblée de Gemini sur `1321027`, point 1 : `.env`, `fixtures/archive-service/`, `fixtures/browser/`, `fixtures/reference-candidate/` et `fixtures/calibration-candidate/` n'étaient pas surveillés.** Avant de les ajouter, la session a vérifié que #330 (`feat/311-provided-stack`) ne touche aucun de ces chemins (`gh pr diff 330 --name-only`) et qu'aucun n'a changé depuis G1. Rouge d'abord : un témoin par chemin sur un clone, cinq échecs.
- **Relecture ciblée de Gemini, point 2 : `runner/cli.ts` lance toujours la mesure** (`scripts/measure-process.ts:22`), et il était libre. Sa branche measure est maintenant épinglée par son empreinte (`scripts/measure-branch.ts`). Rouge d'abord, sur un clone : remplacer `values.counted` par `false`, ajouter plus haut une branche `"measure"`, ou changer l'option `counted` passaient. Le témoin des témoins, une option ajoutée à `agent-run` comme dans #330, passe. Le vrai `cli.ts` de #330, fusionné sans conflit sur cette branche par `git merge-file`, garde l'empreinte épinglée.
- **Un test de la session attendait « invalide » pour un `if` ajouté plus haut sur `"measure"`.** Ce `if` devient le début de la branche, donc l'empreinte change sans être invalide : le contrôle la refuse quand même. Le test attend maintenant une empreinte différente, et un autre cas (`const command = "measure"`) éprouve l'invalidité.
- **Relecture Gemini, remarques.** Les corrections admises sont épinglées dans le script et confrontées au fichier de la campagne. La spec dit que la PR de G2 liste tout changement des garde-fous depuis cette PR.

## Leçons

- Un contrôle d'historique Git par chemins doit dire comment il traite les fusions et la simplification. La contre-épreuve sur `--full-history` montre qu'un témoin précis, ici un changement annulé dans sa branche, est le seul moyen de le savoir.
- Une justification de la spec se vérifie sur le code avant d'être écrite : celle d'A5 citait un import qui n'existe qu'en type, et la revue de spec l'a trouvé.
- Un mutant peut faire échouer le calcul par une garde du score plutôt que par ses octets. Le témoin doit alors attendre l'exception précise, jamais « n'importe quelle erreur ».
- Une liste qui « rouvre la spec » quand elle change doit être liée au texte de la spec par un test, sinon la règle n'est qu'une phrase.
- Un gel se raisonne sur ce qui produit les données lues, pas seulement sur ce qui est importé : la catégorie d'un run entrait dans le score par `measure.json`, et la revue de Karim l'a vu là où les deux revues de session l'avaient écrit en limite.
- Un contrôle par chemins doit être conçu contre une fusion qui « ne change rien » par rapport à l'un de ses parents. Le diff combiné de `--cc` est fait pour les conflits, pas pour un gel : la relecture Gemini l'a trouvé, et le témoin d'une branche partie avant G1 le montre.
- Lire du code avec une expression régulière laisse passer les formes qu'on n'a pas imaginées : l'arbre syntaxique suit toutes les formes, et ce qu'il ne peut pas suivre se refuse.
- Un gel qui commence avant la campagne de référence doit lister ce qui a changé entre les deux, plutôt que de déplacer son point de départ : #296 est exclu par son commit et ses chemins, jamais par une date.
- Une fixture qui lit l'état du dépôt (`candidates/`) cassera quand le dépôt grandira : elle se borne à ses propres runs.
- Un fichier qui mêle code gelé et code libre se garde par l'empreinte de sa seule partie gelée, lue sur l'arbre syntaxique : `cli.ts` reste ouvert à #330 sans que sa branche measure puisse bouger. Le gel d'un chemin entier aurait bloqué l'étape 7.
- Un fichier attendu ne se corrige pas à la main, même pour un champ de provenance : on le réécrit par le générateur, puis on montre que le reste est identique à l'octet.

## Vérifier soi-même

```sh
node scripts/score-allowlist.ts
```

Observé en `2981155`, arbre propre hors fichiers attendus (le contrôle ne lit que l'historique), abrégé :

```
Allowlist of score/ holds from G1 e86130b96994b9d8d1f2adc5dd0dc110d9749825: 14 commits examined, 6 excluded (PR 270, 272).
2110c7ec3002d498a4df68e263f853fa1a384bdc (admitted fix)
…
32dfa92dd9f12f00e936c9ebee0704fc06ecfa19 (before the AS-IS campaign, its measure paths only)
…
ea6bf5eecc5f681042fc8a1349b2a8e3e9f78c7a
b6282fe6c5e80d09aca68fbddda3eaa73fd5ced9
97f935fe7c9e36cf25a44cb0b003f67547a23804
2981155ad7af38c28713bf213a6938f5c27a502f
```

Le dernier commit examiné est celui qui crée `runner/measure-command.ts`, à sa version épinglée.

```sh
npx vitest run --project pure tests/verdict
```

Observé en `1321027` : `Tests  107 passed (107)`, quatre fichiers. Après la relecture ciblée, sur l'arbre de son commit avant l'écriture de la fiche : `Tests  121 passed (121)`, cinq fichiers.

```sh
node tests/verdict/write-expected.ts && git diff --stat
```

Observé en `2981155`, arbre propre : seul `provenance.json` change (`writtenAt`, `b6d3fa4a…` devient `2981155a…`), et les trois fixtures nouvelles s'ajoutent. Les deux profils AS-IS et les six fixtures d'avant sont identiques à l'octet.

```sh
node scripts/measure-branch.ts
```

Observé pendant la session, sur l'arbre du commit de la relecture ciblée avant son écriture : `measure-branch:a4343d247d3dd714bbaf82146d701a0e5badfb0e49467bbc24d6163a2abce394`, la valeur épinglée dans `PINNED_VERSIONS`.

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
  - un contournement délibéré (réécrire la liste ou le contrôle) n'est couvert que par la relecture humaine des PR ;
  - l'API de TypeScript 7 que lisent `scripts/runtime-imports.ts` et `scripts/measure-branch.ts` est marquée instable ;
  - l'empreinte de `cli.ts` ne voit pas un changement de `values` fait plus haut sans le texte `"measure"` (par exemple `values.counted = false` dans une autre branche) : contournement délibéré, laissé à la relecture humaine ;
  - un changement de run s'écrit à deux endroits (`CHANGED_FIELDS` et `changed`).
