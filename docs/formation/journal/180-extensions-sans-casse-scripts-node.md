# #180 · Étape 4 · Analyse statique : extensions sans casse et scripts node sans extension

## Objectif

La porte ESLint (#138) choisissait ses fichiers par un motif sensible à la
casse : elle ne lisait ni `evil.JS`, ni un script sans extension, que Node
exécute pourtant. Un candidat pouvait renommer ses fichiers pour échapper à la
porte. Ce ticket applique la règle de Karim (01/12) : on n'écarte jamais un
fichier sur un critère que le candidat contrôle.

## Notions à connaître

- **Le champ `files` d'ESLint** : il dit à quels fichiers un bloc de
  configuration s'applique, et quels fichiers sont lus. Ses motifs sont
  sensibles à la casse. —
  [configuration-files.md, v9.39.5](https://raw.githubusercontent.com/eslint/eslint/v9.39.5/docs/src/use/configure/configuration-files.md)
  (source de la documentation de la version épinglée)
- **`path.extname`** : rend l'extension d'un chemin, et une chaîne vide pour
  un nom qui commence par son seul point (`.js`). —
  [Node 22, path](https://nodejs.org/docs/latest-v22.x/api/path.html)
- **Shebang** : première ligne `#!…` d'un script, qui nomme le programme qui
  l'exécute. — [execve(2)](https://man7.org/linux/man-pages/man2/execve.2.html)
- **Chargement des modules par Node** : Node exécute aussi un fichier sans
  extension ou d'extension inconnue. —
  [Node 22, modules](https://nodejs.org/docs/latest-v22.x/api/modules.html)

Liens ouverts le 2026-12-01 (`curl -L`) : chacun répond `200`.

## Ce qui a été construit

- **`gates/tools/eslint/eslint.config.js`** : le champ `files` passe
  de motifs à des fonctions, `withExtension` (fin du nom, sans casse) et `isNodeScript` (fichier sans extension à shebang node). Le
  second passage, qui importe cette configuration, suit la même règle.
- **`tests/fixtures/eslint-candidates/renamed/`** : le candidat défectueux.
- **`tests/gates/eslint-stack.test.ts`** : trois tests, sur le vrai conteneur.
- **`docs/specs/04-gates.md`** : précisions de #180. `gates/eslint.ts` : son
  en-tête seulement.

## Les choix faits et pourquoi

- **Des fonctions dans `files`** plutôt qu'un motif `[jJ][sS]` : la casse et
  le shebang se lisent au même endroit. ESLint 9.39.5 les accepte (code de
  `@eslint/config-array`, puis vraie exécution).
- **La fin du nom** plutôt que `extname` : `.js` seul est un fichier que Node
  exécute, et l'ancien motif le lisait.
- **Un script sans extension est lu comme un `.js`**, avec la même limite : un
  `return` de premier niveau échoue à `parse-errors`.
- **Shebang : `node` ou `nodejs` comme commande**, avec ou sans version, par
  `env` ou `-S`. « Toute ligne qui contient node » est écartée : elle lisait
  un script python placé sous `/home/node`.
- **Un nom qui finit par un point (`start.`) et un nom caché (`.start`)** sont
  sans extension : sinon, un point suffisait à échapper à la porte.
- **Tests sur le vrai conteneur seulement** : la règle vit dans la
  configuration d'ESLint, dont les plugins ne sont pas installés sur l'hôte.

## Difficultés rencontrées

- **Le fichier `.js` échappait à la porte.** Trouvé par les deux revues
  (normes et spec). Cause : la première version comparait `extname`, vide pour
  `.js`. ESLint lisait ce fichier par ses motifs par défaut, sans aucune règle
  du banc, et il comptait comme analysé : pire que l'état d'avant. Correction :
  comparer la fin du nom, test rouge d'abord.
- **Un lien symbolique arrêtait ESLint.** Trouvé par les deux revues, et
  reproduit en rouge (`EISDIR: illegal operation on a directory, read`).
  Cause : `readFileSync` suit un lien vers un dossier ou cassé. Correction :
  `ENOENT` et `EISDIR` laissent le fichier de côté ; les autres erreurs
  remontent.
- **Le shebang trop large.** Trouvé par les deux revues : `[^\n]*node` prenait
  tout `node` de la ligne, dont `/home/node/.venv/bin/python3`. Reproduit en
  rouge (`parse-errors` en échec). Correction : `node` comme nom de commande.
- **Un BOM invisible dans la configuration.** Symptôme : à la relecture du
  diff, `^?#!` s'affichait sans son `﻿`. Cause : le caractère lui-même
  avait été écrit. Résolution : échappement remis, un seul caractère trouvé.
- **Verrou du banc tenu par une autre session** (worktree `migrabench-130`) :
  `npm test` a répondu `refused-lock`. Résolution : attendre sa libération,
  sans interrompre l'autre session.
- **Première suite complète en échec** au commit `f293343`, arbre propre :
  `tests/gates/audit-stack.test.ts` rend `ToolMissing` (« The OSV npm database
  is missing »). Cause : base OSV figée absente de cette copie (hors Git).
  Résolution : `npm run osv-db`, suite relancée.

## Leçons

- Remplacer un motif par du code demande un test de ce que le motif prenait
  déjà, pas seulement de ce qu'il manquait : `.js` l'a montré.
- Un fichier lu par l'outil sans les règles du banc est plus dangereux qu'un
  fichier non lu : il compte dans `examined` et passe pour sain.
- Une fonction qui lit le contenu ajoute des pannes que le motif n'avait pas :
  essayer un lien, un dossier et un lien cassé.
- Une règle large « par prudence » fabrique de faux échecs : chaque
  élargissement demande aussi un témoin qui ne doit pas être pris.

## Vérifier soi-même

```sh
npm test -- tests/gates/eslint-stack.test.ts
```

Attendu (Docker) : `Test Files  1 passed (1)`, `Tests  9 passed (9)`. Relevé
dans la session de #180, fichiers de `f293343` présents (seuls diffèrent un
retour à la ligne de la spec et l'écriture de `﻿`).

```sh
npm test
```

Attendu, après `npm run stack:up`, au commit `f293343`, arbre propre :
`Test Files  119 passed (119)`, `Tests  1436 passed (1436)`.

## Pour aller plus loin

- Limite connue : un fichier lancé par `node fichier` sans shebang node, un
  script `sh` qui se relance avec node, ou une extension inconnue (`x.txt`)
  échappent encore à la porte, alors que Node les exécute.
- #138 : la porte d'origine. ADR 0009 : les outils d'analyse figés.
- #100 : l'étalonnage du délai de la porte.
