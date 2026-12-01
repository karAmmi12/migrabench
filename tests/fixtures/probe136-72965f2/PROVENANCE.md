# Provenance : sonde de #136 sur le commit `72965f2`

Copies, sans aucune modification (vérifiées avec `cmp`), de trois `run.json`
écrits le 2026-12-01 par la sonde `.probes/136/run-gate.ts` (dépôt ignoré par
Git), sur un arbre propre au commit `72965f2` de la branche
`feat/135-136-bundle-weight-tsc`. La sonde appelle `installTsc` puis `runTsc`
de `gates/tsc.ts`, comme la porte : `npm ci` du lock du banc
(`gates/tools/tsc/`) dans l'image d'exécution `migrabench-runtime`, puis
`node /tools/run.mjs` sans réseau, sur une copie de travail du dossier donné
(`linux/arm64`, TypeScript 7.0.2). Le fichier est écrit comme la porte écrit
son brut `gates/tsc/run.json`.

| Copie | Dossier vérifié | Mode | Code de tsc |
|---|---|---|---|
| `run-project.json` | projet de la sonde, ci-dessous | `project` | 1 |
| `run-vite.json` | `tests/fixtures/tsc-vite-template/candidate`, dépendances installées par `npm ci --ignore-scripts` dans l'image d'exécution | `build` | 1 |
| `run-vite-no-deps.json` | la même fixture, sans `node_modules/` | `build` | 1 |

Relevé :

- `run-project.json` : trois erreurs sur une ligne chacune (`TS2578`, deux
  `TS2322`) ; `--listFiles` liste `/candidate/node_modules/dep/index.d.ts`,
  `/candidate/src/a.ts` et `/candidate/src/b.ts`, pas `outside.ts`, hors
  `include` ; `--showConfig` porte `"strict": true` et `"files"`.
- `run-vite.json` : une erreur, `src/App.tsx(125,14): error TS2322`, dans le
  projet référencé `tsconfig.app.json` ; le `--showConfig` de la racine n'a
  pas de `files`, ceux des deux projets référencés en ont.
- `run-vite-no-deps.json` : deux erreurs `TS2688` sans fichier, chacune
  suivie de deux lignes en retrait. Elles masquent l'erreur de `src/App.tsx`.

## Projet de la sonde (`.probes/136/project`)

`tsconfig.json` :

```json
{ "compilerOptions": { "strict": true, "noEmit": true, "module": "nodenext", "types": [] }, "include": ["src"] }
```

`src/a.ts` :

```ts
import { dep } from "dep";
// @ts-expect-error
export const fine: number = 1;
export const shape: { id: number; name: string } = { id: 1, name: 2 };
export const n: number = dep;
```

`src/b.ts` : `export const b = 1;` ; `outside.ts` : `export const outside = 1;` ;
`node_modules/dep/index.d.ts` : `export const dep: string;`, avec
`node_modules/dep/package.json` : `{"name":"dep","types":"index.d.ts"}`.
