# #200 · Étape 5 · S4. Campagne et relevés bruités

## Objectif

Le profil d'un run (#197) comparait un candidat à **une** mesure du candidat de
référence. Une seule mesure ne dit pas si un relevé est stable : Lighthouse
varie d'une exécution à l'autre, et un résultat du legacy peut ne pas se
reproduire. Le ticket introduit la **campagne** : un fichier versionné qui
réunit cinq mesures comptées du candidat de référence au même commit du banc,
sous le même étalonnage et avec la même empreinte de contexte des images. Ces
cinq mesures vérifient le déterminisme des relevés, donnent à chaque relevé
bruité son intervalle [min, max], et la médiane d'un outil se compare à cet
intervalle (ADR 0011).

## Notions à connaître

- **Campagne, relevé bruité, référence instable** : les trois mots du ticket,
  définis dans `GLOSSARY.md` (section « Score »), ajoutés par ce ticket. Les
  décisions viennent de l'ADR 0011
  (`docs/adr/0011-profil-compare-au-legacy.md`, « Résultats relevés ») et de la
  revue de conception publiée dans les commentaires de #200.
- **Mesure comptée** : une mesure du banc lancée avec `--counted`, seulement
  sur un commit de `main`, versionnée sous `results/counted/` et jamais
  retirée. Sa provenance est contrôlée à l'ajout par le job « Provenance des
  mesures comptées », qui exige que `measureId` soit le nom de son dossier.
  Source : `.github/workflows/counted-provenance.yml` et
  `scripts/counted-provenance.ts` (#97).
- **Déclenchement manuel d'un workflow** : `gh workflow run measures.yml
  --ref main` lance le workflow « Mesures » sur la branche choisie, à son
  dernier commit. Le job y fait une mesure comptée du candidat de référence.
  Source : documentation officielle GitHub,
  [« Manually running a workflow »](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
- **Largest Contentful Paint** : le moment où le plus grand élément visible de
  la page est rendu. Une valeur plus basse est meilleure, à l'inverse du score
  Lighthouse. C'est pour cela que la comparaison a un sens par métrique.
  Source : documentation officielle Chrome,
  [« Largest Contentful Paint »](https://developer.chrome.com/docs/lighthouse/performance/lighthouse-largest-contentful-paint).
- **Empreinte de contexte des images** (`environment.imageContexts`) :
  l'empreinte des fichiers à partir desquels les images du legacy et de
  l'archive sont construites. Elle est identique dans les cinq mesures de la
  campagne, faites sur cinq runners, alors que l'identifiant d'une image
  change à chaque construction (attestations BuildKit, #102).

## Ce qui a été construit

- `score/campaign.ts` : ce que donnent les cinq références.
  - `campaignReadings` range chaque relevé en déterministe ou en bruité, avec
    son intervalle. Il liste les relevés sans valeur dans une référence. Les
    relevés sont les valeurs des résultats mesurés et des gravités d'axe.
    Lighthouse est bruité par déclaration : la table des critères le range en
    `noisy`.
  - `medianAgainstInterval` compare la médiane des runs complets d'un outil à
    l'intervalle. `lighthouseMedians` le fait pour les cinq métriques
    Lighthouse.
  - `lighthousePositions` place la valeur d'un run dans l'intervalle (dessous,
    dedans, dessus, non mesuré), sans verdict.
- `score/campaign-file.ts` : `checkCampaign` contrôle un fichier de
  `results/campaigns/` contre les mesures versionnées, et refuse une campagne
  incohérente.
- `score/profile.ts` :
  - `runProfile` reçoit les cinq références d'une campagne, distinctes, et
    les contrôle chacune.
  - Un résultat jugé ou un scénario sur lequel les références divergent
    devient `reference-unstable`.
  - La ligne Lighthouse devient `noisy`, avec ses intervalles.
  - Le contrôle « même campagne » compare aussi `imageContexts`, l'image du
    navigateur et la version de Chromium.
  - Le format passe à `run-profile/4`.
- `score/readings.ts` : la comparaison HAR contrôle chaque référence.
  `axeComparison` écarte les couples présents dans certaines références
  seulement, ou dont la gravité varie (`axeSeverityUnstable`).
- `score/criteria.ts` : la sorte `pending-threshold` devient `noisy`.
- `results/counted/20261203T00*-25755f0-reference-candidate/` : les cinq mesures
  comptées, copiées sans modification des artefacts `measures-reference`.
- `results/campaigns/20261203-25755f0-reference.json` : la première campagne.
- Tests :
  - `tests/score/campaign.test.ts` : la médiane, les références qui divergent,
    le déterminisme et Lighthouse ;
  - `tests/score/campaign-file.test.ts` : les refus du fichier de campagne ;
  - `tests/score/versioned-campaign.test.ts` : la vraie campagne ;
  - `tests/score/score-variants.ts` : les variantes partagées des tests du
    score.
- `GLOSSARY.md` : « relevé bruité », « référence instable » ; la campagne cite
  `imageContexts`.

## Les choix faits et pourquoi

La revue de conception est publiée dans l'issue. Karim a tranché D1, D3, C3
et B1, puis validé les autres points, avec une correction sur A1.

- **A1, contexte des images au lieu des identifiants d'images** (correction de
  Karim). Deux mesures au même commit `52303ae` portaient des empreintes
  d'image du legacy différentes. Les identifiants changent à chaque
  construction, l'empreinte de contexte non. Une mesure sans
  `imageContexts` fait refuser la campagne.
- **A2, la campagne liste toutes les mesures comptées de référence de son
  commit**, et exactement cinq terminées. Écarté : choisir cinq mesures parmi
  plus, ce qui reviendrait à choisir l'intervalle. Une mesure invalide est
  listée à part (`remeasured`).
- **A5, `runProfile` exige cinq références distinctes.** Écarté : garder
  l'ancienne signature à une référence, qui laissait un appelant choisir sa
  référence (revue de spec, puis relecture ciblée).
- **B1, cinq exécutions séparées de « Mesures »** (décision de Karim). Écarté :
  cinq mesures dans une même exécution. Elles tourneraient sur un même
  runner et donneraient un intervalle plus étroit que la variation d'un runner
  à l'autre.
- **C3, `reference-unstable`** (décision de Karim) : listé, sans effet sur
  l'état. Écarté : refuser la campagne à toute variation. Un résultat de
  piège qui varie fait quand même refuser la campagne, parce que chaque
  référence doit planter les pièges.
- **D1, un sens par métrique** (décision de Karim, écart validé à la lettre de
  la spec) : `score` plus haut est meilleur ; `lcp`, `tbt`, `cls`,
  `speedIndex` plus bas est meilleur.
- **D3, seule la médiane d'un outil se compare** (décision de Karim). Le
  profil d'un run affiche la position de sa valeur, sans effet sur l'état.
  Écarté : comparer chaque run, ce qui rendrait bruitée la répartition des
  états d'un outil.
- **D5, un run sans Lighthouse compte pour la pire valeur.** Écarté : le
  retirer de la médiane, ce qui ferait gagner un candidat qui fait échouer la
  mesure.
- **Décidé seul : `campaignReadings` reçoit les résultats bruités par
  déclaration en paramètre.** Le test sur les vraies mesures peut ainsi
  montrer qu'un relevé qui varie passe en bruité sans s'appuyer sur la
  déclaration de Lighthouse.
- **Décidé seul : les vieux tests du profil présentent cinq fois la même vraie
  mesure, sous cinq identifiants** (`campaignOf`). Le test « agree with a
  single reference » montre que cinq références concordantes donnent la même
  comparaison qu'une seule.

## Difficultés rencontrées

- **Deux mesures comptées homonymes.** Sur les cinq premières exécutions,
  lancées d'affilée sur `1a28b98`, deux (46997382438 et 46997390560) ont
  démarré leur mesure dans la même seconde. Elles ont produit le même
  `measureId`, `20261202T234621Z-1a28b98-reference-candidate`, avec des
  contenus différents. La copie en a écrasé une. Le contrôle de provenance
  exige `measureId` égal au nom du dossier : les deux ne pouvaient pas être
  versionnées. Résolution (décision de Karim) : écarter les deux, sans choisir
  entre elles, et ouvrir #217.
- **`main` avait avancé pendant les mesures** (`25755f0`, #214). Une mesure
  comptée ne se lance que sur la tête de `main`, et la campagne exige un seul
  commit. Il était donc impossible de compléter les trois mesures de
  `1a28b98`. Résolution (décision de Karim) : relancer cinq mesures à
  `25755f0`, espacées de 65 s ; aucune mesure de `1a28b98` n'est versionnée.
- **Garde-fou de l'ADR 0008.** `npm test` a échoué sur
  `tests/gates/passed-rule.test.ts` : deux comparaisons d'une issue à
  `"passed"` dans le score. Corrigé : elles passent par `gateResultPassed`.
- **Garde-fou « aucun nombre global ».** Les intervalles de la ligne
  Lighthouse sont des nombres dans un critère. Ce sont des valeurs recopiées
  des références, pas un nombre global : `referenceIntervals` rejoint les
  chemins permis du test.
- **Revue de spec : l'ordre des références décidait (bloquant).** Avec des
  références `[failed, not-evaluable ×4]`, la variation n'était testée que
  sur la réussite. La ligne était alors comparée ou `reference-not-evaluable`
  selon la première référence. Corrigé : une référence a une issue parmi
  réussi, échoué et non conclu (`issueOf`), et la ligne est instable dès que
  deux issues diffèrent.
- **Revue de spec : un appelant pouvait choisir sa référence (bloquant).**
  `runProfile` acceptait une référence ou un sous-ensemble des cinq. Corrigé :
  il en exige cinq. La relecture ciblée a ensuite trouvé que cinq fois la même
  mesure passait encore. Corrigé : un `measureId` en double est refusé.
- **Revue de spec : la position d'un run était dite en verdict.** La ligne
  Lighthouse portait `better`/`equal`/`worse`, vocabulaire réservé à la
  médiane d'un outil. Corrigé : `below`, `inside`, `above`, `not-measured`.
- **Revue de spec : couple axe dont la gravité varie.** Un couple présent en
  `serious` dans les cinq références et en `critical` dans une seule restait
  stable en `serious`. Corrigé : `axeSeverityUnstable` le rend instable à
  toutes ses gravités.
- **Revue des normes : déclarations en double.** Le caractère bruité de
  Lighthouse et la liste des gravités d'axe étaient écrits en dur dans
  `score/campaign.ts`, à côté de la table des critères. Corrigé : ils sont
  dérivés de la table. `concluded` est réutilisé. La constante `LIGHTHOUSE`
  est partagée. La boucle de contrôle des références est commune. Le contrôle
  d'exhaustivité lit le commit par son accesseur, qui refuse une mesure qui
  ne le porte pas.

## Leçons

- **Un identifiant fait de la seconde et du commit n'est pas unique en
  CI.** Des exécutions lancées en parallèle démarrent dans la même seconde.
  Il faut espacer les lancements ou mettre l'exécution dans l'identifiant
  (#217). On l'a vu au téléchargement des cinq artefacts.
- **Une campagne au même commit se lance d'un coup, sans fusion entre les
  lancements**, et se vérifie aussitôt. Une fusion sur `main` pendant
  l'attente a rendu trois mesures inutilisables.
- **Avec plusieurs références, chercher l'ordre caché.** Prendre
  `legacies[0]` dès que les références « concordent » suppose une notion de
  concordance assez fine. La revue de spec a trouvé qu'elle ne l'était pas
  (réussite contre issue entière).
- **Un contrôle de nombre ne suffit pas contre le choix de la référence** :
  il faut aussi des mesures distinctes. La relecture ciblée l'a montré
  sur la première correction.

## Vérifier soi-même

- Les tests du score, sans la pile ni le verrou du banc :

  ```sh
  git checkout 6a62a6b && npx vitest run tests/score
  ```

  Observé à 6a62a6b, arbre propre : `Test Files  7 passed (7)`,
  `Tests  140 passed (140)`.

- La vraie campagne contrôlée contre les mesures versionnées :

  ```sh
  npx vitest run tests/score/versioned-campaign.test.ts
  ```

  Observé à 6a62a6b, arbre propre : `Tests  5 passed (5)`.

- Le `lcp` Lighthouse des cinq références, qui varie d'une mesure à l'autre :

  ```sh
  node -e 'const c=require("./results/campaigns/20261203-25755f0-reference.json");for(const r of c.references){const m=require("./"+r+"/measure.json");console.log(m.measureId, m.gates.find(g=>g.gate==="lighthouse").values.lcp)}'
  ```

  Observé :
  `20261203T001754Z-25755f0-reference-candidate 168.64055`,
  `…001904Z… 168.01385`, `…002001Z… 170.41245`, `…002113Z… 168.6496`,
  `…002234Z… 169.21435`. L'intervalle de la campagne est donc
  [168.01385, 170.41245].

- Le rouge du premier cycle, observé pendant la session, avec le test écrit
  et `score/campaign.ts` absent : `npx vitest run tests/score/campaign.test.ts`
  a donné `Test Files  1 failed (1)`, `Tests  no tests` (module introuvable).

## Pour aller plus loin

- #217 : un `measureId` unique pour les mesures faites en CI.
- #202 (S6) : le profil d'outil appelle `lighthouseMedians` sur les runs
  complets d'un outil.
- #203 (S7) : le rapport affiche les intervalles des relevés bruités, dont
  les compteurs HAR « à interpréter » qui varient, que le profil d'un run ne
  porte pas.
- Limite : une campagne doit être refaite à chaque commit du banc où l'on
  mesure des outils (égalité stricte du commit, A1).
