# #310 · Étape 7 · S1. Score : second gel, configuration dans deux campagnes, kit de cadrage

## Objectif

L'étape 7 réutilise les dix runs sans cadrage de décembre et ajoute dix runs cadrés. Ces deux séries entrent dans une campagne nouvelle, avec un second gel (G2). Le score de l'étape 6 ne savait pas lire une telle campagne. Il ne connaissait qu'un gel, une configuration ne pouvait appartenir qu'à une campagne, et un run hors de la campagne relue était orphelin. Ce ticket apprend au score à contrôler G2, les configurations dans deux campagnes, le kit de cadrage recalculé depuis les fichiers versionnés et le relevé des conditions de chaque lancement cadré. Tout cela sans toucher aux fichiers de `score/` que la liste blanche de #329 interdit.

## Notions à connaître

- **G1 et G2** : G1 (`e86130b`) est le gel des critères de l'étape 6. G2 fige, avant le premier run cadré, le kit de cadrage et les seuls fichiers de `score/` qui ont pu changer depuis G1. Après G2, aucune correction ne touche au kit (ADR 0016, `docs/adr/0016-second-gel-et-reutilisation-des-runs.md` ; spec 07, « Le second gel »).
- **Liste blanche de `score/`** : seuls treize fichiers de `score/` peuvent changer entre G1 et G2. Un fichier de `score/` n'importe aucun nouveau fichier hors de `score/`. `node scripts/score-allowlist.ts` le contrôle sur l'historique (#329).
- **Relevé des conditions** : avant un run cadré, le runner compare treize conditions à celles des cinq runs sans cadrage du même outil : version de l'outil, image, modèle servi, VM, règles de la passerelle, etc. Il rend l'une de trois issues : conforme, écart ou non vérifiée (spec 07, « Trois issues, et trois seulement »). Le score ne croit pas le relevé : il recalcule les valeurs attendues et relit ce qu'il peut.
- **Format porcelaine de `git status`** : `--porcelain` donne une sortie « easy-to-parse » et stable d'une version de Git à l'autre ; `--untracked-files=all` liste chaque fichier non suivi, pas seulement son dossier : https://git-scm.com/docs/git-status. Le lecteur des fichiers de cadrage s'en sert pour refuser un arbre modifié.
- **`exactOptionalPropertyTypes`** : avec cette option de TypeScript, une propriété optionnelle ne reçoit pas `undefined` ; il faut l'omettre : https://www.typescriptlang.org/tsconfig/#exactOptionalPropertyTypes. D'où les `...(x === undefined ? {} : { x })` du chargeur.
- **`lstatSync`** : comme `stat`, sans suivre les liens symboliques ; avec `throwIfNoEntry: false`, un chemin absent rend `undefined` au lieu d'une erreur. Source de référence : les déclarations `@types/node` 22.20.5 (`node_modules/@types/node/fs.d.ts`, « Does not dereference symbolic links »), et une exécution locale qui rend `undefined` sur un chemin absent.

## Ce qui a été construit

- `score/freeze.ts` : le second gel.
  - Ordre G1 < G2 < commit du banc.
  - Changements listés entre les deux gels (`betweenFreezes`), limités à `BETWEEN_FREEZES_ALLOWLIST`, copie de la liste blanche.
  - Après G2, ni `NEVER_ADMITTED` ni le kit de cadrage (`FRAMING_KIT_PATHS`) ne changent.
  - Mesures exemptées par la liste `prompts/framing/exempted-measures.json` (`exemptedMeasures`) ou par une campagne suivante (`laterExemptions`).
- `score/freeze-git.ts` : `measureFileDigests`, le sha256 de chaque fichier du dossier d'une mesure.
- `score/campaign-file.ts` : les champs d'une campagne avec G2, contrôlés par `checkSecondFreezeFields`.
  - Les champs : `secondFreeze`, `betweenFreezes`, `configurations`, `kitCampaign`, `previousCampaign`, `measures`, `refusedConditions`.
  - `measures` doit lister toutes les mesures comptées du commit du banc, à leurs empreintes.
  - `checkCampaignConfigurations` contrôle les configurations listées ; `checkPreviousCampaign` ancre G1 et les corrections admises sur la campagne AS-IS.
- `score/configuration.ts` et `score/configuration-git.ts` : le kit de cadrage d'une configuration cadrée.
  - `framingKit` : deux skills, la notice, la pile fournie.
  - Le score le recalcule depuis les fichiers versionnés (`framingFiles`) et exige que chaque relevé le répète.
  - Une configuration appartient à la campagne qui la liste.
- `score/kit-campaign.ts` : le format `kit-campaign/2`, qui porte `dockerVm.ncpu`, et `kitCampaignPath`. `score/calibration-runs.ts` et `-git.ts` : l'ancre de l'étalonnage sur G2 (`calibrationFreeze`).
- `score/campaign-checks.ts` : les runs d'une configuration d'une autre campagne (`othersOwning`), en deux temps, ainsi que `results/conditions/` et Docker Desktop sur chaque lancement avec le kit /2.
- `score/conditions.ts` (nouveau, permis par la liste blanche) : le format `conditions/1`.
  - Valeurs attendues lues dans les cinq runs sans cadrage (`expectedConditions`).
  - Recoupement avec le relevé du lancement, la ligne 1 de sa passerelle et le journal de la sonde.
  - Catégorie recalculée des relevés refusés (`readingCategory`) et contrôle de campagne (`checkCampaignConditions`).
- `report/load.ts` : le chargeur branche tout cela.
  - Le kit vient de la campagne.
  - Les autres configurations, les campagnes suivantes, les conditions et les exemptions sont lues dans le dépôt.
- `scripts/exempted-measures.ts` et `prompts/framing/exempted-measures.json` : la liste des quinze mesures de décembre, écrite par le script en `78f3d5e` sur un arbre propre (commit `8074ca4`).
- Les tests sont dans `tests/score/` et `tests/report/` :
  - `second-freeze`, `framing-kit-campaign`, `framing-configuration`, `two-campaigns`, `conditions`, `framing-campaign-file` et `exempted-measures` ;
  - `framing-as-is-replay`, qui relit l'AS-IS sur un clone du dépôt où une configuration cadrée a déjà un run ;
  - `kit-as-is`, étendu aux configurations cadrées.
- `docs/specs/07-cadrage.md` : la précision du 16/12/2026, qui reprend les décisions de la revue de conception.

## Les choix faits et pourquoi

- **Configuration dans deux campagnes** : la nouvelle campagne liste ses configurations (`configurations`). Option écartée : modifier le champ `campaign` des fichiers sans cadrage, ce qui aurait changé des fichiers relus par l'AS-IS. Choix validé par Karim en revue de conception (point 1).
- **Runs d'une autre campagne, en deux temps** : avant le fichier de la nouvelle campagne, un identifiant cadré de `score/hypothesis.json` suffit. Ensuite, la configuration doit être listée par la campagne, avec une déclaration antérieure à G2. Option écartée : exiger le fichier de campagne dès le premier run, ce qui aurait cassé la relecture de l'AS-IS pendant S5 à S9. Karim a ajouté la condition sur G2 (point 2).
- **Quinze mesures exemptées, avec le sha256 de chaque fichier**, au lieu d'un simple chemin : une mesure remplacée sous le même chemin serait passée (points 3 et 4).
- **`framingKit` recalculé** depuis les fichiers versionnés, au lieu d'être seulement comparé entre configurations. C'est le changement demandé par Karim au point 10. L'empreinte d'un dossier est le sha256 du JSON des paires (chemin, sha256), triées par chemin.
- **Fixtures du relevé de conditions** calculées depuis les vrais `agent-run.json` et `gateway.jsonl` des dix runs. Le format `conditions/1` n'a pas encore de vrai fichier (S3 l'écrira). Le premier vrai relevé (S5) est ajouté en fixture : critère posé dans #314 (point 7). La sonde refusée par le quota combine la ligne 1 d'un vrai journal de Claude Code et une vraie réponse 429 du journal d'Antigravity, `run-03`.
- **`kitCampaignPath(file)`** dans le score, alors que `runner/agent-run/run.ts` et `launch-phase-d.ts` gardent `KIT_CAMPAIGN_PATH` : le runner relève de S3 (point 11).
- **Décidé seul** :
  - un relevé refusé dont toutes les valeurs sont conformes est refusé (la comparaison d'agent-run serait fausse) ;
  - un G2 sans configuration cadrée, ou une configuration cadrée sans lancement, est « non évaluable » ;
  - deux configurations sans cadrage du même outil sont refusées, au lieu de laisser l'ordre choisir les valeurs attendues ;
  - un relevé refusé « non vérifiée » exige le journal de sa sonde. La relecture Gemini a montré que ce choix refusait à tort un arrêt d'agent-run avant la sonde : il est restreint (voir « Difficultés rencontrées ») ;
  - un G1 de la nouvelle campagne différent de celui de l'AS-IS est refusé.

## Difficultés rencontrées

- **`exactOptionalPropertyTypes`** : écrire `secondFreeze: undefined` pour retirer un champ ne passait pas le typecheck. Le champ est désormais retiré par déstructuration (`const { secondFreeze: _, ...rest } = file`).
- **Témoin du lien symbolique** : un lien non commité était refusé comme changement de l'arbre, avant d'atteindre le contrôle du lien. Le témoin ne testait donc pas ce qu'il disait. Le test committe le lien, puis le retire.
- **« No test files found »** : `npx vitest run tests/verdict tests/report tests/score` ne trouvait rien. Il faut `--project pure` et des barres obliques finales.
- **17 échecs dans `hypothesis.test.ts`** après l'ajout de `framingKit` : les configurations cadrées de ses fixtures ne déclaraient pas de kit. La fabrique `tests/score/agent-records.ts` le déclare désormais.
- **Typage du test des conditions** : le type local `Reading` du test ne passait pas pour `ConditionsReading`. Corrigé par une conversion déclarée (`asReading`).
- **Revue des normes, quatre erreurs** :
  - `checkCampaignConditions` réussissait sans rien examiner : G2 sans configuration cadrée, ou configuration cadrée sans lancement. Il rend désormais « non évaluable ».
  - Deux configurations sans cadrage d'un outil laissaient l'ordre choisir les valeurs attendues. Elles sont maintenant refusées.
  - L'issue déclarée d'un relevé refusé n'était jamais comparée à sa catégorie recalculée. Elle l'est désormais.
  - Un relevé de lancement absent devenait `"{}"`, avec un message trompeur. Il est maintenant refusé sous son nom.
  - Correction en `31f1170`, avec quatre témoins rouges d'abord. Le témoin « run sans relevé » d'`expectedConditions` a été écrit après le code.
- **Revue des normes, constante en double** : `AS_IS_CAMPAIGN` était recopiée dans `scripts/exempted-measures.ts`. Elle est désormais importée. Le script relancé laisse `exempted-measures.json` inchangé.
- **Revue de la spec, cinq erreurs**, corrigées en `bb12bad`, chacune avec un témoin rouge d'abord :
  - un `framingKit` calculé sans un fichier de la pile fournie, dont `provided-stack-images.json`, passait. Chaque fichier est désormais exigé ;
  - le code de la pile fournie (`runner/provided-stack/`, `fixtures/archive-service/server.ts`) n'était pas gelé par G2. Il l'est maintenant, comme `prompts/framing/` ;
  - les mesures d'une campagne suivante n'étaient pas rapportées à ses candidats. Elles le sont désormais ;
  - un relevé refusé « non vérifiée » sans journal de sa sonde passait sans que rien ne soit relu. Il est maintenant refusé ;
  - G1 et les corrections admises de la nouvelle campagne n'étaient pas ancrés sur l'AS-IS. Ils le sont désormais.
- **Relecture Gemini de `69620b1`, conditions et kit**. Chaque point a eu un témoin rouge d'abord :
  - **sonde exigée à tort** (bloquant 3) : le choix « un relevé non vérifiée exige sa sonde » refusait un arrêt d'agent-run avant la sonde. La sonde n'est plus exigée que si les onze conditions lues avant elle sont présentes et conformes, ou si le relevé donne une valeur de la sonde. Les cas permis sont écrits dans la spec 07, comme contrat de S3 ;
  - une réponse 200 sans modèle servi, à côté d'un modèle servi, rendait « non vérifiée » et pouvait cacher un autre modèle. `servedConditions` la refuse désormais. Aucun des dix journaux de décembre n'a de réponse 200 sans `served` ;
  - `probeValues` ne vérifiait ni le nom du journal de la sonde ni sa ligne de règles, et laissait passer un modèle servi « trouvé » sans réponse 200. Ces trois cas sont maintenant refusés ;
  - `framingFiles` sautait un lien symbolique sur un dossier de skill, et comptait les fichiers ignorés par Git. Il lit désormais `git ls-files -s` : un lien (mode `120000`) est refusé, et un fichier ignoré ne change aucune empreinte ;
  - `secondFreeze` manquait aux champs que la provenance des campagnes confronte à l'API, alors qu'il ancre l'étalonnage. Il y est ajouté ;
  - un dossier de `results/conditions/` au nom d'une configuration sans cadrage était admis. Il est désormais refusé.
- **Relecture Gemini de `69620b1`, gel et corrections**, chaque point avec un témoin rouge d'abord :
  - **fichiers gelés lus dans l'arbre de travail** (bloquant 1) : `prompts/framing/campaign.json` et `exempted-measures.json` étaient lus sur le disque au moment du score. Ils se lisent désormais au commit de G2 (`frozenFile`), et toute différence à HEAD ou dans l'arbre est refusée. Le témoin couvre aussi un changement commité puis annulé dans l'arbre ;
  - **corrections admises avant G2** (bloquant 4) : une entrée d'`admittedFixes` antérieure à G2 sautait le contrôle de `betweenFreezes`. Seules les corrections de la campagne précédente (#270, #272) restent admises avant G2. Toute autre est refusée, même listée dans `betweenFreezes`.
- **Relecture Gemini de `69620b1`, relevés refusés et mesures abandonnées**, chaque point avec un témoin rouge d'abord :
  - **relevés de `results/conditions/` lus dans l'arbre** (bloquant 2) : un relevé refusé pouvait être réécrit, supprimé, ou ajouté avant G2. Chaque dossier se lit désormais à son commit d'ajout (`conditionsReadings`), comme les relevés d'interruption. Un commit qui le touche ensuite, un fichier supprimé (`deletedConditions`) ou un ajout qui ne suit pas G2 sont refusés ;
  - les mesures abandonnées (`abandoned`) de la campagne cadrée auraient été prises pour des mesures non listées à la relecture de l'AS-IS. `laterExemptions` les exempte désormais, pour les seuls candidats de cette campagne et le candidat de référence.

## Leçons

- **Un contrôle de campagne doit dire ce qu'il a examiné.** La revue des normes a trouvé un `checkCampaignConditions` qui réussissait sur une liste vide. À chaque boucle de contrôle, on se demande désormais ce qui se passe quand elle ne tourne pas.
- **« Recalculer » couvre tout le chemin du fichier jusqu'au gel.** Recalculer `framingKit` ne suffisait pas : le code de la pile n'était pas gelé, et un fichier manquant était sauté sans bruit (revue de la spec). Un kit recalculé doit être gelé entier et exiger chacun de ses fichiers.
- **Une contre-épreuve montre qu'un test d'intégration détecte.** Sans le branchement des autres configurations dans `report/load.ts`, deux des trois tests de `framing-as-is-replay` échouent ; le code a ensuite été remis à l'identique. On la garde pour tout test écrit après le code.
- **Un fichier produit se régénère sur un arbre propre, dans un commit à part.** `exempted-measures.json` cite le commit du script (`78f3d5e`), et le script relancé après la correction ne l'a pas changé.

- **Une règle « pas de sonde, pas de verdict » doit dire quand la sonde n'a pas pu avoir lieu.** Exiger la sonde partout refusait un arrêt légitime avant elle (relecture Gemini, bloquant 3). Une exigence se borne aux cas où l'étape précédente a réussi, et ces cas s'écrivent dans le contrat du producteur (S3).
- **Un fichier compté par le score est un fichier suivi par Git.** Parcourir le disque comptait des fichiers ignorés et suivait un lien sur dossier (relecture Gemini). `git ls-files -s` donne la liste et le mode de chaque fichier.

- **Un fichier gelé se lit au commit du gel.** Lire `campaign.json` sur le disque permettait de le changer puis de le remettre (relecture Gemini, bloquant 1). La règle d'or : un contrôle de gel lit Git au commit du gel, et compare HEAD et l'arbre à ce contenu.

## Vérifier soi-même

```sh
node scripts/score-allowlist.ts
```

Observé à `bb12bad` : `Allowlist of score/ holds from G1 e86130b96994b9d8d1f2adc5dd0dc110d9749825: 25 commits examined, 6 excluded (PR 270, 272).`

```sh
node scripts/exempted-measures.ts && git status --short prompts/framing/
```

Observé : `prompts/framing/exempted-measures.json: 10 measures, 5 references of results/campaigns/20261211-fcd6236-as-is.json`, sans changement du fichier versionné.

```sh
npx vitest run tests/score/conditions.test.ts tests/score/second-freeze.test.ts tests/score/framing-campaign-file.test.ts
```

Observé à `bb12bad` : `Tests  62 passed (62)` (22, 31 et 9).

```sh
npx vitest run tests/report/framing-as-is-replay.test.ts
```

Observé : `Tests  3 passed (3)`, en environ 16 s : trois clones du dépôt.

## Pour aller plus loin

- S2 et S3 (#311, #312) : versionner `prompts/framing/provided-stack-images.json`, faire écrire `conditions.json` et `probe-gateway.jsonl` par agent-run, et faire porter `docker.ncpu` et `framingKit` aux relevés. `runner/agent-run/run.ts` doit passer à `kitCampaignPath`.
- #314 (S5) : le premier vrai relevé de conditions, copié en fixture et relu par le lecteur `conditions/1`.
- Limite connue : un relevé d'interruption cadré n'est recoupé que sur les valeurs qu'il porte.
- ADR 0016, voies A et B : un écart ferme la réutilisation des runs pour la campagne.
