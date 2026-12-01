# Candidats TypeScript de la porte tsc

Petits candidats écrits pour `tests/gates/tsc-stack.test.ts` (#136), lancés
sur la vraie image d'exécution. Ce ne sont pas des fichiers produits par le
banc. Aucun n'a de dépendance : chacun pose `"types": []` et sa `lib`.

- `passing/` : un projet valide, vérifié par `tsc -p` ; il passe.
- `composite/` : une racine qui a des fichiers et référence un projet
  `composite` ; valide, il passe (sans `--noEmit` en mode build, tsc refusait
  `TS6310`).
- `nocheck-project/` : `"noCheck": true` et une erreur de type ; il échoue.
- `nocheck-build/` : un projet référencé qui pose `"noCheck": true`, avec une
  erreur de type ; il échoue.
- `js-only/` : un programme fait d'un `.js` et d'un `.d.ts`, sans source
  TypeScript ; non évaluable.
- `incremental/` : `"incremental": true` et une erreur de type. Le test lui
  ajoute un `.tsbuildinfo` périmé, écrit par le vrai tsc ; il échoue.
- `illegible/` : un `tsconfig.json` illisible ; tsc signale l'erreur et
  vérifie quand même les fichiers : il échoue.
