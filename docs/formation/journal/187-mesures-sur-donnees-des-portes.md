# #187 · ci(scope): measures also runs when the data read by gates and oracle changes

## Objectif

Le job « Mesures » se lance quand `gates/` ou ce que les portes importent
change (#184), mais pas quand change une donnée que les portes et l'oracle
lisent à l'exécution : un changement de `fixtures/users.json` ou du jeu de
dossiers modifie des verdicts sans lancer la preuve sur la vraie pile. Le ticket
ajoute ces données aux chemins de `measures` et un test qui les relève dans le
code. Il corrige aussi un trou plus ancien, que ce test a mis au jour.

## Notions à connaître

- **Portée d'un job lourd** : `JOB_PATHS` dans `scripts/ci-scope.ts` liste, par
  job, les chemins dont une PR doit toucher au moins un pour que le job tourne.
  Un chemin qui finit par `/` désigne un dossier, les autres un fichier. Source
  de référence : `scripts/ci-scope.ts` (le code de la règle, sans documentation
  externe) et `PROTOCOL.md`.
- **Donnée lue à l'exécution** : un fichier que le code ne `import` pas mais
  ouvre (`readFileSync`, `readFile`), comme `fixtures/users.json`. Le relevé des
  imports de #184 ne le voit pas. Source de référence : le test de
  `tests/ci-scope.test.ts` (aucune documentation externe).
- **Preuve sans commit cité** : une preuve cite l'état exact où elle a été
  obtenue (règle de preuve de `CLAUDE.md`).

## Ce qui a été construit

- `scripts/ci-scope.ts` : `fixtures/users.json` et `fixtures/legacy-app/` (en
  entier) rejoignent les chemins de `measures`, ainsi que `oracle/archive-reference.ts`
  et `oracle/collect.ts`, importés par la porte HAR. `gates/` couvrait déjà
  `gates/expected-payloads.json` et `gates/tools/`.
- `tests/ci-scope.test.ts` : un test qui relève les chemins `fixtures/…` et
  `gates/…` cités par les `.ts` (hors tests) de `gates/`, de leurs imports et de
  `oracle/` (récursivement), garde ceux qui existent hors code, vérifie que
  quatre fichiers attendus sont trouvés et que chacun déclenche `measures` ; un
  test sur une ressource du legacy ; un test négatif (`fixtures/trial-kit/brief.md`
  ne lance pas `measures`).

## Les choix faits et pourquoi

- **`fixtures/legacy-app/` en entier plutôt que les seuls fichiers lus** : la
  porte HAR lit `Status.java`, `dossiers.json` est dans les ressources, et la
  pile sert le legacy tout entier ; lister chaque fichier laisserait dériver la
  liste. Option écartée : une liste de fichiers. Coût : une édition sans effet
  sur un verdict dans ce dossier lance les mesures (limite ci-dessous).
- **Relevé par un test plutôt que des chemins en dur dans le test** : si une
  porte lit demain un nouveau fichier de `fixtures/`, le test rougit. Les quatre
  fichiers attendus restent en dur, comme témoin que le relevé trouve bien.
- **Pas d'`oracle/` en entier** : le ticket porte sur les données ; le code de
  l'oracle est une autre décision de périmètre (limite ci-dessous).
- **Les deux imports manquants dans ce ticket** : le test des imports de #184
  était déjà rouge ; le corriger ici évite une PR de plus pour deux lignes.

## Difficultés rencontrées

- **Test rouge d'abord** : après l'ajout des tests, `npm test --
  tests/ci-scope.test.ts` donne 3 échecs (`Tests 3 failed | 57 passed (60)`),
  dont `Status.java: expected false to be true`. Preuve de session, avant le
  correctif.
- **Test de #184 déjà rouge** : `oracle/archive-reference.ts: expected false to
  be true`, puis `oracle/collect.ts` après le premier correctif. Cause : la
  porte HAR (#185) a ajouté ces deux imports après que #184 a été écrit. Résolu
  en les ajoutant aux chemins.
- **`sed -i` refusé sur macOS** : `bad flag in substitute command: 'o'`
  (syntaxe BSD, même piège qu'à #184). Résolu avec l'outil d'édition.
- **Vitest refusé hors verrou** : `Vitest runs only under the bench lock held by
  npm test`. Résolu en lançant `npm test -- <fichier>`.
- **Relevé de test trop étroit** : `dataFilesRead()` lisait `oracle/` sans
  récursion et ne voyait pas `oracle/scenarios/`, alors que son commentaire
  disait « ceux de oracle/ ». Trouvé par la revue `/code-review medium` ;
  corrigé par `readdirSync(…, { recursive: true })`.
- **Pas de test négatif** : l'ajout d'un dossier entier faisait craindre un
  déclenchement trop large sans témoin. Trouvé par la même revue ; corrigé par
  le test sur `fixtures/trial-kit/brief.md`.

## Leçons

- Une règle de périmètre doit couvrir ce que le code **ouvre** autant que ce
  qu'il **importe** : #184 ne couvrait que les imports, et la limite est restée
  ouverte un ticket.
- Quand un test relève des fichiers dans le code, son commentaire et son
  parcours doivent dire la même chose (récursion comprise) : la revue a trouvé
  un écart entre les deux.
- Un test de relevé a besoin d'un témoin en dur et d'un cas négatif, pour
  montrer qu'il trouve et qu'il ne déclenche pas tout.
- Un test dérivé du code d'un ticket précédent peut rougir sans que ce ticket
  y touche : le lancer en entier avant d'écrire une règle.

## Vérifier soi-même

```sh
npm test -- tests/ci-scope.test.ts
```

Résultat observé : `Tests 61 passed (61)` (arbre au commit de correction de
cette fiche, voir la PR). Avant le correctif de la revue, au commit `159281d` :
60 tests verts.

```sh
npx tsc --noEmit
```

Résultat observé : aucune sortie d'erreur.

## Pour aller plus loin

- **Limite** : le code de l'oracle (`oracle/support.ts`, `execute.ts`,
  `scenarios/`, `playwright.config.ts`) n'est pas dans les chemins de `measures`
  alors que le job l'exécute ; seul un fichier importé par les portes ou listé
  y figure (relevé par la revue, hors spec de ce ticket).
- **Limite** : le relevé ne reconnaît que les chemins `fixtures/…` et `gates/…`
  écrits en clair ou sous la forme `"fixtures", "x.ext"` ; un chemin construit
  autrement lui échappe.
- **Limite** : `fixtures/legacy-app/` en entier lance les mesures (une
  quarantaine de minutes, #163) même pour une édition de documentation du dossier.
- Ticket lié : #184 (règle de portée), #186 (sa PR), #133 (porte HAR).
