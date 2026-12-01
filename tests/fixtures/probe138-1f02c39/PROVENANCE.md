# Provenance : sonde de #138 sur le commit `1f02c39`

Copies, sans aucune modification (vérifiées avec `cmp`), des `run.json`
écrits le 2026-12-01 à 15:08:24Z par la sonde `.probes/138/probe.sh`
(dossier ignoré par Git), sur un arbre propre au commit `1f02c39` de la
branche `feat/138-static-analysis-gate` (`git status --porcelain` vide). La
sonde fait ce que fait la porte : copie de `gates/tools/eslint/`, `npm ci
--ignore-scripts` dans l'image d'exécution `migrabench-runtime` (réseau
`bridge`), puis `node /tools/run.mjs` sans réseau, le dossier monté en
lecture seule sous `/candidate` (`linux/arm64`, ESLint 9.39.5).

Rebase : la PR #178 a été rebasée sur `main` après la fusion de #137. Le
commit `1f02c39` n'existe plus dans le dépôt ; son équivalent est `071f351`,
où `gates/tools/eslint/` et `tests/fixtures/eslint-candidates/` sont
identiques (`git diff 1f02c39 071f351` vide sur ces chemins, relevé avant de
pousser le rebase).

Réserve : `tests/fixtures/eslint-candidates/defective/dist/src/app.js` était
présent dans l'arbre, mais ignoré par le `dist/` du `.gitignore` racine, donc
absent du commit `1f02c39` et invisible à `git status`. Il est versionné tel
quel (identique, `cmp`, à la copie lue par la sonde) au commit `2e6b3e8`.

| Copie | Dossier | Relevé |
|---|---|---|
| `defective/run.json` | `tests/fixtures/eslint-candidates/defective`, plus `node_modules/x/index.js` (`eval`) | 3 fichiers lus, rien sous `node_modules/` ; 6 constats ; 4 directives signalées par le second passage |
| `parse-error/run.json` | `tests/fixtures/eslint-candidates/parse-error` | 2 fichiers ; `src/broken.ts`, erreur fatale `Parsing error: Expression expected.` (ligne 1, colonne 18) |
| `clean/run.json` | `tests/fixtures/eslint-candidates/clean` | 1 fichier, aucun constat, codes 0 |
| `reference/run.json` | `fixtures/reference-candidate` | 2 fichiers ; `server.js:17`, `security/detect-non-literal-fs-filename` |
| `trial/run.json` | `fixtures/trial-candidates/claude-code-20261126/candidate` | 21 fichiers, 9 constats de trois règles de sécurité |
| `empty/run.json` | un dossier qui n'a qu'un `package.json` | aucun fichier, codes 0, sortie `[]` |

Relevé sur la forme :

- `--no-config-lookup --config` lit la seule configuration du banc :
  l'`eslint.config.js` du candidat, qui ignore tout, est lu comme un fichier
  à analyser ; `.eslintignore` donne seulement l'avertissement
  `ESLintIgnoreWarning` sur stderr ;
- avec `--no-inline-config`, les directives n'ont aucun effet et ne sont pas
  signalées ; avec `noInlineConfig` posé dans la configuration (second
  passage), chacune l'est, `ruleId: null`, `severity: 1`, message « '…' has
  no effect because you have 'noInlineConfig' setting in your config. » ;
- une erreur d'analyse a `fatal: true` et `ruleId: null` ;
- sans `--no-error-on-unmatched-pattern`, un dossier sans fichier à analyser
  fait sortir ESLint avec le code 2 (« No files matching the pattern », essai
  de la même session, non copié).
