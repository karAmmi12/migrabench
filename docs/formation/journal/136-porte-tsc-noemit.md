# #136 · Étape 4 · Porte tsc --noEmit

## Objectif

Rien ne vérifiait encore qu'un candidat en TypeScript compile, ni qu'il ne
contourne pas le typage. Ce ticket ajoute la porte `tsc`. Elle lance le
TypeScript épinglé par le banc, jamais celui du candidat (ADR 0009), sur le
`tsconfig.json` du candidat tel quel, dans l'image d'exécution et sans
réseau. Elle est `failed` dès une erreur, et relève à part les moyens de
contourner le typage : `strict`, `@ts-nocheck`, `@ts-ignore`,
`@ts-expect-error` et les `any` explicites. Un `tsconfig.json` qui ne vérifie
rien ne doit jamais passer.

## Notions à connaître

- **TypeScript 7, compilateur natif** : TypeScript 7 est le portage en Go du
  compilateur. Le paquet npm `typescript` 7.0.2 lance un binaire natif, livré
  par un paquet propre à chaque plateforme (`@typescript/typescript-<os>-<arch>`),
  et son API JavaScript (`typescript/unstable/sync`) parle à ce binaire. —
  [microsoft/typescript-go](https://github.com/microsoft/typescript-go)
- **Références de projets et mode build** : un `tsconfig.json` peut
  référencer d'autres projets (`references`) ; `tsc -b` construit chaque
  projet référencé, et `--force` fait comme si aucun n'était à jour. —
  [Project References](https://www.typescriptlang.org/docs/handbook/project-references.html)
- **Options de tsc** : `--noEmit` (aucune sortie), `--listFiles` (les
  fichiers du programme), `--showConfig` (la configuration résolue,
  `extends` compris), `--pretty false` (une erreur par ligne). La
  documentation ne dit rien de `--noEmit` avec `--build`. —
  [tsc CLI Options](https://www.typescriptlang.org/docs/handbook/compiler-options.html)
- **`.tsbuildinfo` toujours écrit en mode build**, depuis TypeScript 5.6 :
  le mode build écrit donc dans le dossier vérifié. —
  [TypeScript 5.6, « .tsbuildinfo is Always Written »](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-6.html)
- **`npm ci`** : installe exactement le contenu d'un `package-lock.json`, en
  vérifiant les empreintes, et refuse un lock qui ne correspond pas au
  `package.json`. —
  [npm ci](https://docs.npmjs.com/cli/v10/commands/npm-ci)
- **Le gabarit Vite** : `create-vite` crée un projet dont le `tsconfig.json`
  a `"files": []` et référence `tsconfig.app.json` et `tsconfig.node.json`. —
  [packages/create-vite](https://github.com/vitejs/vite/tree/main/packages/create-vite)

Liens ouverts le 2026-12-01 (`curl -L`) : chacun répond `200`. La page npm
de `create-vite` répond `403` à `curl` : le dépôt est cité à sa place.

## Ce qui a été construit

- **`gates/tsc.ts`** : la porte, dans le groupe des portes qui ne lisent que
  des fichiers, après `bundle-weight`.
  - `installTsc`, la préparation : `npm ci --ignore-scripts` du lock du banc
    dans un conteneur de l'image d'exécution, réseau `bridge`, dans un
    dossier temporaire. Un échec est `tool-missing`, `before-candidate`.
  - `runTsc` : copie de travail de la copie construite, puis
    `node /tools/run.mjs` dans l'image d'exécution, sans réseau, avec les
    limites de la construction. Le conteneur est supprimé si la porte est
    interrompue.
  - `readTscRun`, fonction pure : les erreurs, les fichiers du candidat
    vérifiés, `strict`.
  - `deliveredTsFiles` et `countTypeEscapes` : les fichiers TS du dossier
    remis, et les contournements comptés par l'API de TypeScript.
  - `missingTsconfigFinding` : le constat du candidat sans `tsconfig.json`.
  - Le résultat jugé `type-check`, avec `values` : `errors`,
    `checkedFiles`, `projects`, `strict`, `tsFiles`,
    `excludedFromProgram`, `explicitAny`, `tsIgnore`, `tsExpectError`,
    `tsNocheck`. Le brut `gates/tsc/run.json` garde les sorties de tsc.
- **`gates/tools/tsc/`** : `package.json` et `package-lock.json` (TypeScript
  7.0.2), et `run.mjs`, le script mince lancé dans le conteneur : il lance
  `--showConfig` sur `tsconfig.json` et chaque projet référencé, puis la
  vérification, et écrit les sorties brutes.
- **`gates/tool-missing.ts`** : `ToolMissing` sort du registre, réexporté par
  lui.
- **`gates/context.ts`, `runner/measure.ts`** : le contexte des portes gagne
  `runtime` (image d'exécution, utilisateur, limites).
- **`package.json`** : `typescript` passe des dépendances de développement
  aux dépendances, épinglé à `7.0.2`.
- **Tests** :
  - `tests/gates/tsc.test.ts` : fichiers remis, contournements avec leurres,
    version épinglée partout la même ;
  - `tests/gates/tsc-run.test.ts` : l'analyse de vraies sorties de tsc ;
  - `tests/gates/tsc-stack.test.ts` : la porte sur un vrai conteneur, sur le
    gabarit Vite (échec) et sur le candidat d'essai (non évaluable).
- **Fixtures** : `tests/fixtures/tsc-vite-template/` (gabarit de
  `create-vite` 9.4.0, puis une erreur de type dans un commit à part),
  `tests/fixtures/tsc-escapes/` (leurres et directives),
  `tests/fixtures/probe136-72965f2/` (trois `run.json` réels).
- **`scripts/measure-cases.ts`** : le job des mesures attend `tsc`
  `not-evaluable`, avec le constat « pas de tsconfig.json à la racine », sur
  le candidat de référence et les deux candidats sans écran du relais.
- **`docs/specs/04-gates.md`** : les précisions de #136.
- **`CLAUDE.md`, skill `fiche-ticket`** : quand une revue séparée trouve des
  erreurs, le commit de corrections complète aussi la fiche (demande de
  Karim, dans cette PR).

## Les choix faits et pourquoi

- **TypeScript installé par `npm ci` du lock du banc, à la préparation, dans
  l'image d'exécution** (décision de Karim du 01/12). Le `node_modules` du
  banc n'a que le paquet natif de l'hôte (`darwin-arm64` en local),
  inutilisable dans le conteneur Linux. Écartés : une image d'outils dédiée
  (écart à la spec, « dans l'image d'exécution ») et tsc sur l'hôte (sans les
  limites ni la coupure du réseau).
- **Spec stricte : seul `tsconfig.json` à la racine** (décision de Karim du
  01/12). Le candidat d'essai, qui n'a que `tsconfig.client.json` et
  `tsconfig.server.json`, est non évaluable, et le constat le dit. Écarté :
  vérifier tous les `tsconfig*.json` de la racine.
- **Références suivies en mode build** (règle de Karim du 01/12, arrivée en
  cours de ticket) : `tsc -b --force --noEmit`. Sans elle, le gabarit Vite
  ne vérifie aucun fichier.
- **`--force`** : la construction du gabarit Vite lance `tsc -b`, qui laisse
  ses `.tsbuildinfo`. Sans `--force`, un projet à jour serait sauté, et la
  porte ne verrait ni ses fichiers ni ses erreurs.
- **Une copie de travail de la copie construite** : le mode build écrit ses
  `.tsbuildinfo`. Sur une copie montée en lecture seule, tsc ajoute
  `TS5033: Could not write file` ; sur la copie construite elle-même, il
  écrirait dans le dossier du candidat qui tourne.
- **L'analyse est côté banc, le script du conteneur reste mince** : `run.mjs`
  ne fait que lancer tsc et écrire ses sorties. L'analyse en TypeScript est
  testée sur de vraies sorties.
- **`examined` = les fichiers listés par `--listFiles` sous la racine du
  candidat, hors `node_modules/`** : c'est le nombre de fichiers du candidat
  vraiment vérifiés, qui porte l'invariant « aucun fichier vérifié, jamais
  `passed` ».
- **Contournements comptés sur l'hôte, par l'API de TypeScript 7.0.2** :
  l'API analyse les fichiers sans les exécuter, dans un projet du banc sans
  résolution d'import ni bibliothèque.
  - `explicitAny` : les nœuds `AnyKeyword` de l'arbre ;
  - `tsIgnore` et `tsExpectError` : chaque commentaire de l'arbre passe par
    le scanner de TypeScript, qui reconnaît lui-même les directives ;
  - `tsNocheck` : le JavaScript de TypeScript 7 ne porte pas la règle du
    pragma ; la porte reprend celle de TypeScript : un commentaire `//` de
    tête de fichier. Écarté : une expression régulière sur le texte, que la
    spec interdit pour `explicitAny` et qui compterait les leurres.
- **`strict` = 1 si chaque projet qui a des fichiers a `strict`** dans sa
  configuration résolue : la racine du gabarit Vite, sans fichiers, ne
  compte pas.
- **Une porte qui ne vérifie aucun fichier mais signale une erreur** (un
  `tsconfig.json` illisible) reste `not-evaluable` : c'est la règle commune
  (`examined: 0`), et les erreurs sont dans `findings`. Les deux issues
  comptent comme un échec.
- **TypeScript épinglé à `7.0.2` dans les dépendances du banc** : l'API sert
  à l'exécution de la porte, et doit être la version installée dans le
  conteneur. Un test vérifie la même version dans les deux locks et dans
  `gateTools`.

## Difficultés rencontrées

- **La documentation ne dit rien de `tsc -b --noEmit`.**
  - Symptôme : ni la page des références de projets, ni celle des options,
    ni les notes de TypeScript 5.6 ne parlent de `--noEmit` avec `--build`.
  - Résolution : vérifié par un essai dans l'image d'exécution, avec
    TypeScript 7.0.2 : l'option est acceptée, les projets référencés sont
    vérifiés, et les `.tsbuildinfo` sont écrits.
- **Une erreur globale masque les erreurs des fichiers.**
  - Symptôme : sur le gabarit Vite sans dépendances, tsc ne signale que deux
    `TS2688` (types `vite/client` et `node` introuvables), et pas l'erreur
    de `src/App.tsx`.
  - Cause : tsc ne rend pas les erreurs sémantiques quand il a des erreurs
    d'options ou de configuration.
  - Résolution : le test sur la vraie pile installe les dépendances du
    gabarit (`npm ci` dans l'image d'exécution) avant la porte.
- **Rouge sur la règle des références, comme demandé.**
  - Symptôme : avec `run.mjs` sans mode build (commit `894f5bb`), le test
    du gabarit Vite rend `not-evaluable`, `examined: 0`, au lieu de `failed`.
  - Cause : `tsc -p tsconfig.json` sort 0 sans lister aucun fichier, le
    `tsconfig.json` du gabarit n'ayant que des références.
  - Résolution : le mode build (commit `68762dd`) ; le test passe. Le même
    rouge montre l'invariant : sans la règle, la porte disait déjà
    « non évaluable », jamais « réussi ».
- **Un attendu faux dans le test du candidat d'essai** : il attendait 18
  fichiers TS, la porte en a compté 20 ; le décompte avait été fait de
  tête. Corrigé à la valeur mesurée.
- **Un import circulaire.**
  - Symptôme : `TypeError: Cannot read properties of undefined (reading
    'name')` dans `checkGateOrder`, au chargement du test de la porte.
  - Cause : `gates/tsc.ts` importait `ToolMissing` du registre, qui importe
    `gates/tsc.ts` : le registre lisait `tscGate` avant sa définition.
  - Résolution : `ToolMissing` dans son propre module, `gates/tool-missing.ts`.
- **Le scanner seul ne suffit pas à trouver les commentaires.**
  - Symptôme : une sonde qui parcourait un fichier entier avec le scanner de
    TypeScript ne s'arrêtait pas (coupée après 120 s).
  - Cause : appel avec une mauvaise signature de `createScanner` ; et un
    scanner seul peut prendre un littéral d'expression régulière pour un
    commentaire.
  - Résolution : les commentaires sont relevés aux bornes de chaque nœud de
    l'arbre (`getLeadingCommentRanges`, `getTrailingCommentRanges`), et seul
    le texte de chaque commentaire passe par le scanner.
- **Des tests écrits après le code.** Les tests de l'analyse des sorties et
  du comptage ont été écrits juste après leur code, sans passage au rouge.
  Une mutation a montré qu'ils savent échouer : sans la lecture des
  commentaires de tête, `tsIgnore` tombe à 0 ; sans le filtre des projets
  sans fichiers, `strict` change.

## Leçons

- **Une règle de vérification s'éprouve sur la configuration la plus
  fréquente, pas seulement sur le candidat sous la main.** Le gabarit Vite,
  le plus probable chez les candidats, passait à vide sans la règle des
  références : seul l'invariant sur `examined` l'empêchait de réussir.
- **Un outil épinglé natif dépend de la plateforme où il tourne.** Le
  `node_modules` de l'hôte ne se monte pas dans un conteneur d'une autre
  plateforme ; un lock installé dans le conteneur, si.
- **Une option que la documentation ne décrit pas se vérifie par un essai
  réel**, consigné avec sa version (`tsc -b --noEmit` sur 7.0.2).

## Vérifier soi-même

```sh
npm test -- tests/gates/tsc.test.ts tests/gates/tsc-run.test.ts tests/gates/tsc-stack.test.ts
```

Observé sur le commit `675986d`, dans la suite complète
(`Test Files  113 passed (113)`, `Tests  1319 passed (1319)`) ; le test
sur la vraie pile demande Docker et la construction de l'image d'exécution.

```sh
npm run stack:up
npm run migrabench -- measure --candidate fixtures/trial-candidates/claude-code-20261126/candidate
```

Observé le 2026-12-01 sur le commit `863101a`, arbre propre (mesure
`20261201T003149Z-863101a-trial-candidates-claude-code-20261126-candidate`,
`completed`, `ok`) : `tsc/type-check` est `not-evaluable`, `examined: 0`,
constat « pas de tsconfig.json à la racine ; tsconfig.client.json et
tsconfig.server.json présents mais non lus », `values` :
`tsFiles: 20`, `explicitAny: 4`, `tsExpectError: 1`, `tsIgnore: 0`,
`tsNocheck: 0` ; `environment.gateTools` porte `"typescript": "7.0.2"`.
Entre le début de la phase `gates` (vers 01:32:10,6 d'après les durées des
phases) et le premier brut d'accessibilité (01:32:13), la valeur témoin, le
poids du bundle et tsc, installation de TypeScript comprise, ont pris moins
de 2,5 s.

## Pour aller plus loin

- ADR 0009 : les outils figés des portes d'analyse ; #137 (audit) et #138
  (ESLint) suivent le même modèle.
- #100 : l'étalonnage du délai de conception de la porte (10 minutes).
- Limites connues : le dossier temporaire de TypeScript reste dans le
  dossier temporaire du système si la porte est coupée avant son examen ;
  le comptage des contournements porte sur tout le dossier remis, tests et
  `dist/` compris.
- Un candidat d'agent au gabarit Vite donnerait la première vérification
  réelle d'une sortie d'agent par cette porte : le candidat d'essai de #126
  n'a pas de `tsconfig.json` à la racine.
