# #275 · kit-as-is : la déclaration d'une configuration, pas ses runs (bloque les PR de run de la phase C)

## Objectif

Le test « the configurations of the campaign » de
`tests/score/kit-as-is.test.ts` exigeait que chaque configuration de
`results/configurations/` ait `runs: []`, `substituted: []` et
`interruptions: []`. Pendant la phase C, `agent-run` ajoute chaque run à
`runs` : le test échouait sur chaque PR de run (#273, #274). Le ticket fait
comparer au test la seule déclaration de la configuration, sans rien
supposer du contenu des listes.

## Notions à connaître

- **Déclaration d'une configuration** : les champs qu'une configuration
  `configuration/2` fixe avant son premier run (outil, cadrage, répertoire,
  modèle, modèles annexes, effort, accès, empreintes du kit…). Ils ne
  changent plus après le premier run. `runs`, `substituted` et
  `interruptions` grandissent à chaque run, et `campaign` s'ajoute en
  phase D. Source de référence : `score/configuration.ts`, interface
  `ConfigurationFile` et `DECLARED_FIELDS`, et la spec de l'étape 6, section
  « Configuration `configuration/2` » (`docs/specs/06-campagne-as-is.md`).
- **`toMatchObject` et `toEqual` de Vitest** : `toMatchObject` vérifie qu'un
  objet contient un sous-ensemble de propriétés, et `toEqual` compare tous
  les champs, récursivement. Source : la documentation des types de Vitest
  5.1.0 installée dans le dépôt
  (`node_modules/vitest/dist/chunks/config.d.B3YV4t0O.d.ts`, version
  documentée : « Used to check that a JavaScript object matches a subset of
  the properties of an object » et « This matcher recursively checks the
  equality of all fields »).
- **Correction admise** (`admittedFixes`) : un commit postérieur au gel des
  critères qui change un chemin gelé (`gates/`, `oracle/`, `score/`), et que
  le fichier de campagne doit lister. Source de référence :
  `score/freeze.ts`, `FROZEN_PATHS` et `checkCriteriaFreeze`.

## Ce qui a été construit

- `tests/score/kit-as-is.test.ts` :
  - `DECLARATIONS` : la déclaration attendue de chacune des deux
    configurations, écrite en littéral. Les empreintes du kit sont recalculées
    sur `prompts/as-is/` et sur le run de contrôle.
  - `expectCampaignConfiguration` : compare tous les champs de la
    configuration avec `toEqual`, sauf `runs`, `substituted`, `interruptions`
    et `campaign`, puis vérifie que les trois listes sont des tableaux. Elle
    ne lit aucun run.
  - un nouveau `describe` qui la vérifie sur des configurations construites
    à partir de la configuration versionnée de Claude Code : listes remplies
    acceptées, douze déclarations modifiées refusées, listes absentes
    refusées.

## Les choix faits et pourquoi

- **La déclaration comparée en entier avec `toEqual`**, plutôt que quatre
  champs avec `toMatchObject` : l'ancienne assertion ne voyait ni un modèle
  changé ni un accès changé. Le second test du même `describe` en contrôlait
  une partie, mais `offCampaign`, `servedModels` ou un outil changé passaient.
  Un `toEqual` refuse aussi un champ ajouté.
- **Des déclarations écrites en littéral**, plutôt que lues dans le fichier
  versionné : une valeur attendue qui serait relue dans le fichier comparé
  donnerait un test tautologique. Seules les empreintes du kit sont
  calculées, sur des sources indépendantes de la configuration
  (`prompts/as-is/` et le relevé du run de contrôle).
- **`campaign` exclu de la déclaration** : ce champ s'ajoute en phase D, et
  le même test aurait alors échoué de la même façon. Il ne figure pas non
  plus dans `DECLARED_FIELDS` de `score/configuration.ts`. Le test ne
  vérifie pas sa forme : le score le fait.
- **Les listes contrôlées par leur forme seule** (`Array.isArray`) : le
  contenu des runs est l'affaire du score (`checkConfiguration`), et l'issue
  demande de ne lire aucun résultat de candidat pour décider de
  l'assertion.
- **`DECLARED_FIELDS` non réutilisé** : la constante n'est pas exportée, et
  `score/` ne doit pas être touché (chemin gelé). Le test liste lui-même les
  champs qui grandissent.

## Difficultés rencontrées

- Premier test rouge, sur l'assertion extraite telle quelle dans
  `expectCampaignConfiguration` : 2 tests sur 9 échouaient. « passes a
  configuration whose lists grew » montrait le défaut du ticket. « refuses
  a configuration whose declaration changed » montrait un second défaut, que
  l'issue n'avait pas nommé : un modèle, un accès ou un outil changés
  passaient l'ancienne assertion. Les deux sont corrigés par la comparaison
  de la déclaration entière.
- En relisant le diff, il manquait des témoins pour `customModel`,
  `servedModels` et un identifiant inconnu. Ils sont ajoutés, et
  l'identifiant inconnu échoue parce qu'aucune déclaration ne lui
  correspond.

## Leçons

- Une assertion sur un fichier qui évolue doit séparer ce qui est figé de ce
  qui grandit. Le `toMatchObject` qui mêlait la déclaration et des listes
  vides n'a tenu que jusqu'au premier run (#273).
- Extraire l'assertion telle quelle avant de la corriger a montré, au test
  rouge, qu'elle était à la fois trop stricte (les listes) et trop lâche (le
  modèle).

## Vérifier soi-même

```sh
npx vitest run tests/score/kit-as-is.test.ts
```

Attendu (commit 5bdce09) : `Tests  9 passed (9)`.

```sh
git fetch origin agent-run/claude-code-without-framing/run-01
git show FETCH_HEAD:results/configurations/claude-code-without-framing.json > results/configurations/claude-code-without-framing.json
npx vitest run tests/score/kit-as-is.test.ts
git checkout -- results/configurations/claude-code-without-framing.json
```

Attendu : la configuration de la PR #273 (commit 2ec0afd, `runs` à une
entrée) passe, `Tests  9 passed (9)`. Relevé sur l'arbre de cette session
avant le commit, avec le test corrigé et la configuration remplacée.

```sh
npx vitest run --project pure
```

Attendu : `Test Files  154 passed (154)`, `Tests  2586 passed (2586)`.

## Pour aller plus loin

- #273 et #274 : les PR de run de la phase C que ce test bloquait.
- #239 : la phase D, où `campaign` s'ajoute aux configurations.
- `checkConfigurationHistory` dans `score/configuration.ts` : la vérification
  de la même immuabilité dans l'historique Git, que fait le score.
