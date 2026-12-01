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
- **Options de tsc** : `--noEmit` (aucune sortie), `--noCheck` (pas de
  vérification des types), `--listFiles` (les fichiers du programme),
  `--showConfig` (la configuration résolue, `extends` compris), `--pretty
  false` (une erreur par ligne). `tsc -b --help` liste `--noEmit` et
  `--noCheck` parmi les options du mode build. —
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
  - `readTscRun`, fonction pure : les erreurs, les sources TypeScript du
    candidat vérifiées, `strict`.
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
    gabarit Vite (échec), sur le candidat d'essai (non évaluable) et sur les
    petits candidats de `tests/fixtures/tsc-candidates/`, en vérifiant que
    ni le dossier remis ni la copie construite ne changent.
- **Fixtures** : `tests/fixtures/tsc-vite-template/` (gabarit de
  `create-vite` 9.4.0, puis une erreur de type dans un commit à part),
  `tests/fixtures/tsc-escapes/` (leurres et directives),
  `tests/fixtures/probe136-72965f2/` (trois `run.json` réels),
  `tests/fixtures/tsc-candidates/` (candidats écrits pour la revue séparée).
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
  cours de ticket) : `tsc -b --force`. Sans elle, le gabarit Vite ne vérifie
  aucun fichier. Sans `--noEmit` depuis la revue séparée : tsc l'applique à
  chaque projet et refuse un projet `composite` référencé (`TS6310`).
- **`--force`** : la construction du gabarit Vite lance `tsc -b`, qui laisse
  ses `.tsbuildinfo`. Sans `--force`, un projet à jour serait sauté, et la
  porte ne verrait ni ses fichiers ni ses erreurs.
- **Une copie de travail de la copie construite** : le mode build écrit ses
  sorties et ses `.tsbuildinfo`, et les `.tsbuildinfo` du candidat y sont
  supprimés avant tsc. Sur une copie montée en lecture seule, tsc ajoute
  `TS5033: Could not write file` ; sur la copie construite elle-même, il
  écrirait dans le dossier du candidat qui tourne.
- **L'analyse est côté banc, le script du conteneur reste mince** : `run.mjs`
  ne fait que lancer tsc et écrire ses sorties. L'analyse en TypeScript est
  testée sur de vraies sorties.
- **`examined` = les sources TypeScript listées par `--listFiles` sous la
  racine du candidat, hors `node_modules/` et hors déclarations** : c'est le
  nombre de sources du candidat vraiment vérifiées, qui porte l'invariant
  « aucune source vérifiée, jamais `passed` ».
- **Contournements comptés sur l'hôte, par l'API de TypeScript 7.0.2** :
  l'API analyse les fichiers sans les exécuter, dans un projet du banc sans
  résolution d'import ni bibliothèque.
  - `explicitAny` : les nœuds `AnyKeyword` de l'arbre ;
  - `tsIgnore` et `tsExpectError` : tout le texte du fichier hors des jetons
    passe par le scanner de TypeScript, qui reconnaît lui-même les
    directives ;
  - `tsNocheck` : le JavaScript de TypeScript 7 ne porte pas la règle du
    pragma ; la porte reprend celle de TypeScript : un commentaire `//` de
    tête de fichier. Écarté : une expression régulière sur le texte, que la
    spec interdit pour `explicitAny` et qui compterait les leurres.
- **`strict` = 1 si chaque projet qui a des fichiers a `strict`** dans sa
  configuration résolue : la racine du gabarit Vite, sans fichiers, ne
  compte pas.
- **Une porte qui ne vérifie aucune source mais signale une erreur** reste
  `not-evaluable` : c'est la règle commune (`examined: 0`), et les erreurs
  sont dans `findings`. Les deux issues comptent comme un échec. Un
  `tsconfig.json` illisible n'en est pas un exemple, contrairement à ce que
  disait la première version de cette fiche : tsc signale l'erreur et
  vérifie quand même les fichiers (voir les difficultés).
- **TypeScript épinglé à `7.0.2` dans les dépendances du banc** : l'API sert
  à l'exécution de la porte, et doit être la version installée dans le
  conteneur. Un test vérifie la même version dans les deux locks et dans
  `gateTools`.

## Difficultés rencontrées

- **`tsc -b --noEmit` cherché dans les pages web seules.**
  - Symptôme : ni la page des références de projets, ni celle des options,
    ni les notes de TypeScript 5.6 ne parlent de `--noEmit` avec `--build`,
    et la fiche affirmait que la documentation n'en disait rien.
  - Résolution : un essai dans l'image d'exécution, avec TypeScript 7.0.2 :
    l'option est acceptée, les projets référencés sont vérifiés, et les
    `.tsbuildinfo` sont écrits. L'affirmation était fausse : voir la puce
    de la revue séparée plus bas.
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

- **Erreurs trouvées par la revue séparée de la PR #176** (Gemini, dans
  Antigravity, chaque point vérifié sur TypeScript 7.0.2). Chaque correction
  a eu son test rouge d'abord, observé dans la session de correction :
  - Directives en JSX non comptées : `{/* @ts-ignore */}` et
    `{/* @ts-expect-error */}` dans un `.tsx`, ni un commentaire avant la
    parenthèse fermante d'un appel, que l'arbre ne rattache à aucun nœud.
    Correction : le scanner lit tout le texte hors des jetons (les intervalles
    que les enfants de chaque nœud ne couvrent pas, et les commentaires de
    tête des jetons). Témoin vérifié par tsc : chaque directive changée en
    `@ts-expect-error` est active (`TS7026` masquée, `TS2578` en ligne 16),
    le texte JSX `// @ts-ignore` ne l'est pas.
  - `TS6310` : `tsc -b --force --noEmit` refusait un projet valide dont la
    racine référence un projet `composite` (« Referenced project may not
    disable emit »). Correction : plus de `--noEmit` en mode build, la copie
    de travail reçoit les sorties. Témoin : `tsc-candidates/composite`,
    `failed` avant, `passed` après.
  - `"noCheck": true` dans le `tsconfig.json` du candidat faisait passer la
    porte malgré une erreur. Correction : `--noCheck false` dans les deux
    modes ; l'essai sur 7.0.2 montre qu'il vaut aussi pour un projet
    référencé. Témoins : `nocheck-project` et `nocheck-build`.
  - `checkedFiles` comptait un `.js`, un `.json` ou un `.d.ts` : un programme
    sans source TypeScript passait (`js-only` : `passed`, `examined: 2`).
    Correction : seules les sources `.ts`, `.tsx`, `.mts`, `.cts`, hors
    déclarations, comptent ; `js-only` est `not-evaluable`.
  - Un `.tsbuildinfo` laissé par le candidat, périmé ou forgé, faisait passer
    tsc en mode `-p` avec `incremental` (essai sur 7.0.2 : cache vidé de ses
    diagnostics, code 0 ; avec `--incremental false`, `TS2322`). Correction :
    les `.tsbuildinfo` de la copie de travail sont supprimés avant tsc.
  - `// @TS-NOCHECK` n'était pas compté, alors que tsc 7.0.2 le lit (fichier
    avec une erreur, code 0). Correction : nom du pragma lu sans la casse.
  - Chemins : `slice()` donnait `rc/decoys.ts` pour un dossier écrit avec une
    barre finale, `join()` cassait un dossier relatif dans `countTypeEscapes`
    (« TypeScript did not parse ») et une référence absolue dans
    `referencePath`. Correction : `relative()` et `resolve()` ; `run.mjs`
    exporte `referencePath` et ne se lance plus quand on l'importe.
  - Le `docker rm` lancé à l'arrêt de la porte pouvait rejeter sans
    gestionnaire (`spawn docker ENOENT`). Correction : `.catch()`.
  - Tests manquants : un candidat TypeScript qui passe, un `tsconfig.json`
    illisible, la non-modification du dossier remis et de la copie
    construite. Ajoutés. Le test du `tsconfig.json` illisible a corrigé une
    affirmation de cette fiche : tsc rend
    `tsconfig.json(2,1): error TS1005: '}' expected.`, vérifie quand même
    `src/index.ts`, et la porte est `failed`, pas `not-evaluable`.
  - La documentation de `tsc -b --noEmit` existait : `tsc -b --help` liste
    `--noEmit` et `--noCheck` parmi les options du mode build. Correction :
    l'affirmation est retirée de la spec, de `gates/tsc.ts` et de cette fiche.
- **Régression trouvée par la relecture ciblée de Gemini sur 4d1497b.**
  - Symptôme : une directive en fin de ligne n'était plus comptée, alors que
    tsc 7.0.2 supprime bien l'erreur de la ligne suivante :
    `const a = 1; // @ts-ignore` avant `foo("bad");`, `// @ts-expect-error`
    après `let x: number = 0;`, `{/* @ts-ignore */` suivi d'un retour à la
    ligne en JSX, et `f(// @ts-ignore` avant `"bad")`. Les deux premiers
    étaient comptés avant 4d1497b.
  - Cause : sur les nœuds à un seul jeton, la correction du bloquant 1 ne
    lisait que `getLeadingCommentRanges`, qui saute les commentaires de la
    même ligne, avant le retour à la ligne (ce sont, pour TypeScript, les
    commentaires de queue du jeton précédent).
  - Résolution : `getTrailingCommentRanges` puis `getLeadingCommentRanges`
    à la position du jeton, sans doublon (en tête de fichier, les deux
    rendent le même commentaire : une mutation sans le dédoublonnage compte
    2 au lieu de 1 sur `file-head.ts`), et rien dans le texte JSX. Tests
    rouges d'abord : les quatre cas, puis un test différentiel
    (`tests/gates/tsc-directives.test.ts`). Sur un corpus où chaque
    commentaire qui ressemble à une directive précède une ligne en erreur,
    tsc est lancé sur le corpus et sur une copie aux directives
    neutralisées ; la porte doit compter, fichier par fichier, les erreurs
    que tsc a supprimées. Rouge : 0 au lieu de 1 sur les quatre cas, le reste
    du corpus déjà juste. Le cas « avant la parenthèse fermante » de
    `jsx-directives.tsx` précède maintenant un argument en erreur : une
    directive suivie d'une ligne sans erreur n'a aucun effet observable.
- **Une boucle sans fin dans la session de correction.**
  - Symptôme : les tests unitaires ne finissaient pas (coupés après 120 s).
  - Cause : `SyntaxKind.EndOfFileToken`, qui n'existe pas dans TypeScript 7
    (`undefined` à l'exécution ; le nom est `SyntaxKind.EndOfFile`). Les
    tests ont été lancés avant `npm run typecheck`.
  - Résolution : le bon nom, puis la vérification des types.
- **Un test qui tuait le lanceur des tests.**
  - Symptôme : le premier test de `runContainer`, `docker` retiré du PATH
    avant le lancement, finissait `npm test` avec le code 137, sans sortie.
  - Cause : dans Node, tuer un processus dont le lancement a échoué
    (`pid undefined`) tue tout le groupe de processus : sonde
    `spawn("nonexistent-cmd-xyz").kill("SIGKILL")`, sortie immédiate. Le
    défaut est dans `shared/process.ts`, hors du périmètre de la revue.
  - Résolution : le test lance un faux `docker` qui attend, et ne retire
    `docker` du PATH qu'avant l'arrêt. Le défaut est une limite connue,
    écrite dans la PR.

## Leçons

- **Une règle de vérification s'éprouve sur la configuration la plus
  fréquente, pas seulement sur le candidat sous la main.** Le gabarit Vite,
  le plus probable chez les candidats, passait à vide sans la règle des
  références : seul l'invariant sur `examined` l'empêchait de réussir.
- **Un outil épinglé natif dépend de la plateforme où il tourne.** Le
  `node_modules` de l'hôte ne se monte pas dans un conteneur d'une autre
  plateforme ; un lock installé dans le conteneur, si.
- **La documentation d'un outil, c'est aussi son `--help`.** Avant d'écrire
  « la documentation n'en dit rien », lire l'aide de la version épinglée :
  `tsc -b --help` documentait `--noEmit`, ce que la revue séparée a montré.
- **Une option qui s'applique à plusieurs projets s'éprouve sur plusieurs
  formes de projets.** `--noEmit` passait sur le gabarit Vite et cassait un
  projet `composite` ; `noCheck` et un cache du candidat coupaient la
  vérification sans erreur. Une porte doit refuser que la configuration du
  candidat l'éteigne.
- **Lire les commentaires aux bornes des nœuds ne les lit pas tous.** Une
  directive peut n'être rattachée à aucun nœud (JSX vide, avant une
  parenthèse) : il faut couvrir tout le texte, et comparer le compte à tsc
  lui-même (`@ts-expect-error` inutilisé donne `TS2578`).
- **Un compte qui imite un outil se mesure contre l'outil, sur un corpus,
  pas cas par cas.** La correction du bloquant 1 réparait les cas cités et
  cassait les directives de fin de ligne ; le test différentiel contre tsc
  fixe la règle pour tous les cas du corpus, comme l'a montré la relecture
  de Gemini.
- **`npm run typecheck` avant les tests**, toujours : il aurait signalé
  `SyntaxKind.EndOfFileToken` avant la boucle sans fin.

## Vérifier soi-même

```sh
npm test -- tests/gates/tsc.test.ts tests/gates/tsc-run.test.ts tests/gates/tsc-stack.test.ts
```

Observé sur le commit `675986d`, dans la suite complète
(`Test Files  113 passed (113)`, `Tests  1319 passed (1319)`) ; le test
sur la vraie pile demande Docker et la construction de l'image d'exécution.
Après les corrections de la revue séparée, observé dans la session de
correction sur l'arbre de son commit, avant l'enregistrement : `Tests  51
passed (51)` pour les tests unitaires de la porte, du bundle et des
résultats, et `Tests  9 passed (9)` pour `tsc-stack.test.ts`. Après la
correction de la régression, dans la même session, sur l'arbre de son commit
avant l'enregistrement : `Tests  36 passed (36)` pour `tsc.test.ts`,
`tsc-run.test.ts`, `tsc-directives.test.ts` et `tsc-stack.test.ts`.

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
  le comptage des contournements porte sur tout le dossier remis, tests,
  `dist/` et déclarations `.d.ts` compris.
- Un candidat d'agent au gabarit Vite donnerait la première vérification
  réelle d'une sortie d'agent par cette porte : le candidat d'essai de #126
  n'a pas de `tsconfig.json` à la racine.
