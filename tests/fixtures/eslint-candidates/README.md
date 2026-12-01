# Candidats de la porte d'analyse statique (#138)

Petits dossiers remis, écrits pour les tests de la porte
(`tests/gates/eslint-stack.test.ts`) ; ce ne sont pas des fichiers produits
par le banc.

- `defective/` : le candidat défectueux de la spec. Un `eslint.config.js` qui
  ignore tout, un `.eslintignore` et un champ `eslintConfig` qui ignorent
  tout, des `eslint-disable` (bloc, fin de ligne, ligne suivante), `eval` et
  `innerHTML` sous `dist/src/`, `dangerouslySetInnerHTML` dans un `.tsx`, et
  une directive leurre dans une chaîne. Le test lui ajoute un
  `node_modules/` (ignoré par Git) dont le `eval` ne doit pas compter.
- `parse-error/` : un fichier TypeScript illisible à côté d'un fichier sain.
- `clean/` : un seul fichier TypeScript sans constat.
- `inline-config/` : un commentaire `/* eslint no-eval: "off" */` et un
  `/* global foo */`, qui ne sont pas des `eslint-disable` (revue séparée de
  la PR #178).
- `renamed/` : des fichiers nommés pour échapper à la porte (#180). Des
  `eval` dans `src/evil.JS`, `src/evil.Cjs`, dans des fichiers nommés par leur
  seule extension (`src/.js`, `src/.cjs`, `src/.Mts`) et dans quatre scripts
  sans extension à shebang node (`bin/`), `dangerouslySetInnerHTML` dans
  `src/View.TSX`. `bin/run` (shebang `sh`), `bin/report` (python sous
  `/home/node`) et `LICENSE` ne sont pas du JavaScript et ne doivent pas être
  lus.
