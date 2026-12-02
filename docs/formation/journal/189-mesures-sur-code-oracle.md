# #189 · ci(scope): measures also runs when the oracle code changes

## Objectif

Le job « Mesures » exécute l'oracle sur chaque candidat, mais seuls quelques
fichiers de `oracle/` figuraient dans ses chemins de déclenchement. Un
changement de `oracle/support.ts`, `execute.ts`, `scenarios/` ou
`playwright.config.ts` pouvait changer le verdict de tout candidat sans lancer
la preuve sur la vraie pile, que seul « Mesures » fait sur les candidats. Le
ticket ajoute `oracle/` en entier aux chemins de `measures`, avec ce que
`oracle/` importe hors de lui, et des tests qui le vérifient.

## Notions à connaître

- **Portée d'un job lourd** : `JOB_PATHS` dans `scripts/ci-scope.ts` liste, par
  job, les chemins dont une PR doit toucher au moins un pour que le job tourne.
  Un chemin qui finit par `/` désigne un dossier, les autres un fichier. Source
  de référence : `scripts/ci-scope.ts` (le code de la règle, sans documentation
  externe) et `PROTOCOL.md`.
- **Import transitif** : un fichier importé par un fichier importé. Le relevé
  de `tests/ci-scope.test.ts` les suit de proche en proche, comme pour `gates/`
  (#184). Source de référence : le test (aucune documentation externe).
- **Verrou du banc** : `npm test` tient le verrou du banc du début à la fin, et
  Vitest lancé seul est refusé par son `globalSetup` (#163). Source de
  référence : `scripts/test.ts` et `vitest.config.ts`.

## Ce qui a été construit

- `scripts/ci-scope.ts` : les cinq chemins individuels de `oracle/` dans
  `measures` laissent la place à `oracle/` ; `shared/bench-lock.ts`, importé par
  `oracle/cli.ts`, rejoint la liste.
- `tests/ci-scope.test.ts` : un test exige que chaque fichier de `oracle/`
  (récursivement, `scenarios/` et `playwright.config.ts` compris, avec trois
  témoins en dur) lance `measures` ; `filesImportedByGates()` devient
  `filesImportedBy(dir)`, et un second test fait de même pour les fichiers que
  `oracle/` importe hors de lui.

## Les choix faits et pourquoi

- **`oracle/` en entier plutôt qu'une liste de fichiers** : la décision de
  Karim, et une liste dériverait à chaque nouveau fichier. Option écartée :
  exclure les fichiers d'outillage (`ci-run.ts`, `receipt.ts`…), car un chemin
  de dossier ne sait pas exclure, et seule une liste de fichiers le ferait.
  Coût : voir « Pour aller plus loin ».
- **Un test des imports de `oracle/`, comme celui de `gates/`** : l'ajout du
  dossier entier ne couvre pas ce que son code importe ailleurs. Option
  écartée : ajouter `shared/bench-lock.ts` seul, sans test, ce qui laissait le
  prochain import d'`oracle/` échapper.
- **Généraliser `filesImportedByGates` en `filesImportedBy(dir)`** plutôt que
  copier la fonction : le parcours est le même, `filesImportedByGates` reste un
  alias pour les tests existants.

## Difficultés rencontrées

- **Test rouge d'abord** : après l'écriture du test sur `oracle/`, `npm test --
  tests/ci-scope.test.ts` donne `Tests 1 failed | 61 passed (62)`, dont
  `oracle/browser-versions.ts: expected false to be true`. Preuve de session,
  avant le correctif.
- **Vitest refusé hors verrou** : lancé directement (`npx vitest run`), il
  s'arrête dans `tests/bench-lock-held.setup.ts`. Résolu en lançant `npm test --
  <fichier>`, sans contourner le garde-fou.
- **Verrou du banc tenu par l'étalonnage d'un autre ticket (#100)** :
  `refused-lock: The bench lock is held by calibrate`, deux fois. Résolu en
  attendant sa libération avec une boucle en arrière-plan, sans toucher à ses
  fichiers.
- **`sed -i` refusé sur macOS** : `undefined label 'ests/ci-scope.test.ts'`
  (syntaxe BSD : `-i ''`). Résolu avec `sed -i ''`.
- **Import hors de `oracle/` oublié** : `oracle/cli.ts` importe
  `shared/bench-lock.ts`, absent des chemins ; une PR qui ne change que ce
  fichier ne lançait pas `measures`. Trouvé par la revue `/code-review medium` ;
  corrigé par le test des imports de `oracle/` (rouge d'abord : `shared/bench-lock.ts:
  expected false to be true`, `Tests 1 failed | 62 passed (63)`, preuve de
  session) puis par l'ajout du chemin.

## Leçons

- Ajouter un dossier entier à une règle de portée ne couvre que son contenu :
  ses imports vers d'autres dossiers demandent leur propre relevé. La revue l'a
  montré avec `shared/bench-lock.ts`.
- Quand une règle de portée existe pour un dossier (`gates/`), la même règle
  pour un dossier voisin (`oracle/`) se fait en généralisant le relevé, pas en
  le recopiant.
- Un garde-fou qui refuse (verrou du banc, `globalSetup`) se respecte en
  attendant ou en passant par la commande prévue : le test attend, il ne
  contourne pas.

## Vérifier soi-même

```sh
npm test -- tests/ci-scope.test.ts
```

Résultat observé : `Tests 63 passed (63)` (commit `bbcd9fd`, arbre propre).

```sh
npx tsc --noEmit
```

Résultat observé : aucune sortie d'erreur (commit `bbcd9fd`, arbre propre).

## Pour aller plus loin

- **Limite** : `oracle/` en entier lance `measures` (une quarantaine de minutes
  de runner, #163) même pour un fichier qui ne produit pas de verdict
  (`oracle/ci-run.ts`, `receipt.ts`, `worktree.ts`, `stack-*.ts`), relevé par la
  revue. Les exclure demanderait une liste de fichiers.
- **Limite** : le relevé des imports ne suit que les imports relatifs
  statiques et dynamiques.
- Ticket lié : #187 (données lues), #184 (règle de portée de `gates/`), #188
  (sa PR).
