# #138 · Étape 4 · Analyse statique du code (ESLint)

## Objectif

Un candidat peut livrer du code dangereux : `eval`, `innerHTML` nourri par
l'URL, `dangerouslySetInnerHTML`. Ce ticket ajoute la porte `eslint`, qui
analyse le dossier remis avec l'ESLint épinglé du banc et sa seule
configuration (ADR 0009). Le candidat ne doit pas pouvoir la contourner :
ni par son `eslint.config.js`, ni par un `.eslintignore`, ni par des
`eslint-disable`. Ses directives sont comptées, mais ne coupent rien.

## Notions à connaître

- **ESLint et sa configuration « flat »** : ESLint lit un `eslint.config.js`
  qui liste des blocs (`files`, `plugins`, `rules`, `languageOptions`).
  `--config` désigne le fichier, `--no-config-lookup` interdit d'en chercher
  un autre, `--no-inline-config` neutralise les commentaires
  `/* eslint-disable */`. —
  [command-line-interface.md, v9.39.5](https://raw.githubusercontent.com/eslint/eslint/v9.39.5/docs/src/use/command-line-interface.md)
  (source de la documentation de la version épinglée)
- **`noInlineConfig`** : le même effet que `--no-inline-config`, posé dans la
  configuration (`linterOptions`). —
  [configure/rules.md, v9.39.5](https://raw.githubusercontent.com/eslint/eslint/v9.39.5/docs/src/use/configure/rules.md)
  (source de la documentation de la version épinglée)
- **Plugins de sécurité** : eslint-plugin-security (règles `detect-*`) et
  eslint-plugin-no-unsanitized (Mozilla, `innerHTML`, `insertAdjacentHTML`,
  `document.write`). — [eslint-plugin-security](https://github.com/eslint-community/eslint-plugin-security),
  [eslint-plugin-no-unsanitized](https://github.com/mozilla/eslint-plugin-no-unsanitized)
- **`react/no-danger`** : signale la propriété JSX `dangerouslySetInnerHTML`. —
  [no-danger.md, v7.37.5](https://raw.githubusercontent.com/jsx-eslint/eslint-plugin-react/v7.37.5/docs/rules/no-danger.md)
- **`@typescript-eslint/parser`** : fait lire le TypeScript à ESLint, dont
  l'analyseur par défaut ne lit que le JavaScript. —
  [typescript-eslint, parser](https://typescript-eslint.io/packages/parser/)
- **MPL-2.0** : licence copyleft faible, fichier par fichier, sans condition
  sur le code qui utilise le paquet sans le modifier. —
  [MPL 2.0 FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)

Liens ouverts le 2026-12-01 (`curl -L`) : chacun répond `200`.

## Ce qui a été construit

- **`gates/tools/eslint/`** : le lock du banc (ESLint 9.39.5,
  eslint-plugin-security 4.2.1, eslint-plugin-no-unsanitized 4.1.5,
  eslint-plugin-react 7.37.5, @typescript-eslint/parser 8.73.0, TypeScript
  6.0.3), la configuration `eslint.config.js`, la configuration du second
  passage `eslint.directives.config.js`, et `run.mjs`, le script lancé dans
  le conteneur.
- **`gates/eslint.ts`** : la porte, après `tsc`.
  - `installEslint` : `npm ci` du lock dans l'image d'exécution ; un échec
    ou une version inattendue est `tool-missing`, `before-candidate`.
  - `runEslint` : `run.mjs` sans réseau, le dossier remis en lecture seule.
  - `readEslintRun`, fonction pure : fichiers lus, erreurs fatales, constats
    par règle, directives comptées.
  - `eslintResults` : un résultat jugé par règle (relevé pour
    `security/detect-object-injection`), et `parse-errors`.
- **Tests** : `tests/gates/eslint.test.ts` (lecture des vraies sorties),
  `tests/gates/eslint-stack.test.ts` (vrai conteneur).
- **Fixtures** : `tests/fixtures/probe138-1f02c39/` (vraies sorties, avec
  `PROVENANCE.md`) et `tests/fixtures/eslint-candidates/` (défectueux,
  fichier illisible, propre).
- **CI** : `scripts/measure-cases.ts` attend les résultats d'ESLint sur la
  référence et sur les deux candidats du relais.

## Les choix faits et pourquoi

- **ESLint 9.39.5 plutôt que 10.15.0** (décision de Karim) :
  eslint-plugin-react 7.37.5 ne déclare `eslint` que jusqu'à `^9.7`.
  ESLint 10.16.0, du 27/11, avait de toute façon moins de deux semaines.
- **Parser TypeScript, dans un lock à part** (décision de Karim) : sans lui,
  la porte n'examinerait aucun fichier du candidat d'essai (20 fichiers TS).
  Il demande `typescript` <6.1, alors que la porte tsc épingle 7.0.2 :
  `gates/tools/eslint/` a donc son lock, et `gateTools` nomme sa TypeScript
  `typescript (eslint parser)`. L'option « JavaScript seul » est écartée.
- **MPL-2.0 adoptée** (décision de Karim) pour eslint-plugin-no-unsanitized :
  le paquet est installé, jamais copié ni modifié.
- **`no-eval` et `parse-errors`** (décision de Karim) :
  `security/detect-eval-with-expression` ne prend pas `eval("2 + 2")`, et un
  fichier illisible ne doit pas passer en silence.
- **`security/detect-object-injection` relevée, sans verdict** (décision de
  Karim, après l'ouverture de la PR) : elle signale presque tout accès
  `obj[clé]`. Comptée dans `values.problems` et citée dans `findings`, elle
  ne fait plus échouer. Le candidat d'essai y passait de `failed` (3
  constats) à `measured` ; il échoue encore à deux autres règles.
- **Deux passages d'ESLint** plutôt qu'un compteur de directives écrit par le
  banc : avec `--no-inline-config`, ESLint ne signale pas les directives ;
  avec `noInlineConfig` dans la configuration, il signale chacune. Le
  passage qui juge garde l'option de la spec, et le second ne sert qu'au
  compte. Aucun compteur n'imite ESLint : il n'y a donc pas de test
  différentiel à écrire, les nombres viennent de l'outil.
- **Lancement dans l'image d'exécution, sans réseau, dossier en lecture
  seule** plutôt que sur l'hôte : comme la porte tsc, l'outil ne voit que le
  dossier remis, et l'arrêt au délai passe par `docker rm --force`.
- **Liste des règles déclarée par la porte et vérifiée** : le registre doit
  connaître les noms des résultats sans charger les plugins sur l'hôte ;
  `run.mjs` écrit les règles de la configuration, et la porte refuse une
  liste différente.

## Difficultés rencontrées

- **Directives invisibles avec `--no-inline-config`.** Symptôme : la
  première sonde ne rend aucun message pour les quatre `eslint-disable` du
  candidat défectueux. Cause : avec l'option de ligne de commande, ESLint
  9.39.5 ignore les commentaires sans les signaler. Résolution : second
  passage avec `noInlineConfig` dans la configuration, qui donne un message
  par directive (sonde du même jour).
- **Dossier sans fichier à analyser.** Symptôme : ESLint sort avec le code 2
  et « No files matching the pattern ». Résolution :
  `--no-error-on-unmatched-pattern`, la porte rend alors `not-evaluable`.
- **Fixtures copiées sur un arbre sale.** Symptôme : la sonde au commit
  `1f02c39` relève `?? tests/fixtures/probe138-dabaf7a/` dans
  `git status`. Cause : les copies d'une première sonde, faite avant que
  `run.mjs` écrive les règles, étaient encore là. Résolution : copies
  retirées, sonde relancée sur l'arbre propre, fixtures sous
  `probe138-1f02c39/`.
- **Colonne d'une erreur fatale.** Symptôme : un test attendait la colonne
  19 pour `export const x = (;`. Cause : je l'avais calculée à la main ;
  le parser rend 18. Résolution : la valeur de la vraie sortie.
- **Typecheck du dépôt sur les fixtures.** Symptôme : `npm run typecheck`
  signale `TS1109` dans `tests/fixtures/eslint-candidates/parse-error/src/broken.ts`.
  Résolution : le dossier rejoint les `exclude` de `tsconfig.json`, comme
  les fixtures de tsc.
- **Le `dist/` du candidat défectueux absent de Git.** Symptôme : en CI
  (exécution 46677886900, commit `d48df47`), le test sur la vraie image ne
  trouve que `react/no-danger` : `expected [ 'react/no-danger' ] to deeply
  equal [ 'no-eval', …(3) ]`. Cause : le `.gitignore` racine ignore `dist/`,
  et `tests/fixtures/eslint-candidates/defective/dist/src/app.js` n'a jamais
  été versionné. En local, le fichier était là, et `git status --porcelain`
  ne montre pas un fichier ignoré : l'arbre semblait propre. Résolution : une
  exception `!tests/fixtures/eslint-candidates/**/dist/` dans `.gitignore`,
  et le fichier versionné (identique, `cmp`, à celui de la sonde).
- **Tests écrits avant le code, mais lancés après.** Le fichier
  `tests/gates/eslint.test.ts` a été écrit avant `gates/eslint.ts`, mais je
  ne l'ai pas lancé avant d'écrire le module : son premier passage, déjà sur
  le code, a rendu trois échecs (colonne, message d'arrêt, typecheck).

- **Revue séparée de Gemini, bloquant 1 : chemin avec `:`.** `eslintResults`
  retrouvait les fichiers non analysés en coupant chaque ligne de
  `parseErrors` au premier `:` ; pour `src/a:b.ts` illisible, il gardait
  `src/a`, comptait un fichier analysé, et les 18 règles jugées passaient
  sans avoir rien lu. Correction : `readEslintRun` garde les chemins non
  analysés tels qu'ESLint les donne (`unparsedFiles`), test rouge d'abord
  sur une copie de la vraie sortie.
- **Revue séparée, point 1 : versions épinglées non comparées au lock.** Le
  commentaire de `ESLINT_TOOLS` annonçait une vérification que le test ne
  faisait pas. Correction : un test lit `gates/tools/eslint/package.json` et
  son lock, comme celui de tsc.
- **Revue séparée, point 2 : branches sans test.** Aucun test pour : tous
  les fichiers illisibles, un message supprimé, un commentaire `/* eslint
  … */` qui n'est pas un `eslint-disable`, et l'isolement du dossier remis
  et des bruts. Correction : un test pour chacun (le dernier sur la vraie
  image, avec le candidat `inline-config/`). Ils passaient dès leur
  écriture : les comportements existaient, seuls les tests manquaient.

## Leçons

- Une option d'outil et sa version « configuration » ne font pas toujours la
  même chose : `--no-inline-config` et `noInlineConfig` neutralisent tous
  deux les directives, mais seul le second les signale. Une sonde sur les
  deux l'a montré.
- Quand l'outil compte lui-même, le banc lit son compte au lieu de l'imiter :
  pas de compteur à éprouver, pas de test différentiel à maintenir.
- Avant de copier une fixture, `git status --porcelain` vide, sinon la
  provenance ment ; la sonde l'écrit dans `status.txt`.
- Une fixture sous un nom que le `.gitignore` ignore (`dist/`,
  `node_modules/`) passe en local et manque en CI : après avoir ajouté une
  fixture, `git ls-files` sur son dossier, pas seulement `git status`.
- Une valeur déjà structurée (un chemin) se garde telle quelle ; la relire
  dans une chaîne formatée pour l'affichage la casse au premier caractère
  ambigu (`:` dans un nom de fichier).
- Un commentaire qui annonce une vérification (« vérifiées par les tests »)
  se prouve par le test qu'il nomme, sinon il ment.
- Lancer le test rouge avant d'écrire le module, pas seulement l'écrire :
  ici le rouge n'a pas été observé avant le code.

## Vérifier soi-même

```sh
npm test -- tests/gates/eslint.test.ts
```

Attendu : `Tests  15 passed (15)`.

```sh
npm test -- tests/gates/eslint-stack.test.ts
```

Attendu (Docker) : `Test Files  1 passed (1)`, `Tests  6 passed (6)`,
environ 32 s.

```sh
npm test -- tests/legacy-copy/legacy-copy-real.test.ts tests/measure-cases.test.ts tests/gates/registry.test.ts
```

Attendu : `Test Files  3 passed (3)`, `Tests  236 passed (236)` (les noms
des résultats d'ESLint ne sont pas pris par le témoin de la copie expurgée).

Les deux premières sorties ont été relevées dans la session de correction de
la revue séparée, tous les fichiers de son commit présents ; la troisième au
commit `18e4684`, arbre propre, où la suite complète rend `Tests  1378 passed` et les 4 échecs de
`tests/seam-a/stack-images.test.ts` (pile construite depuis une autre
copie), qui passent (`Tests  5 passed (5)`) après `npm run stack:up`.

## Pour aller plus loin

- #137 : l'audit des dépendances, l'autre porte d'analyse de l'ADR 0009.
- Monter ESLint en 10 quand eslint-plugin-react le permettra : un commit qui
  change l'épinglage (ADR 0009).
- `security/detect-object-injection` n'est que relevée : l'étape 5 dira si
  ses constats comptent dans le score.
- #100 : l'étalonnage du délai de la porte.
