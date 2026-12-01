# Provenance : gabarit Vite React + TypeScript, avec une erreur de type

Fixture de la porte tsc (#136, règle des références décidée par Karim le
01/12). Le gabarit Vite est probablement la forme la plus fréquente chez les
candidats : son `tsconfig.json` ne vérifie rien lui-même (`"files": []`) et
référence `tsconfig.app.json` et `tsconfig.node.json`.

- `candidate/` est la copie du dossier `template-react-ts` du paquet
  `create-vite` 9.4.0 (`npm pack create-vite@latest`, le 2026-12-01 ; sha256
  de l'archive `37bc10d967473e94b20f12ab2b6957b2e22dddf1ded065d88f986ee6204e20e8`),
  sans modification (vérifié avec `diff -r`), plus son `package-lock.json`,
  produit par `npm install --package-lock-only --ignore-scripts` le même jour.
- Un commit à part ajoute à la fin de `src/App.tsx`, fichier du projet
  référencé `tsconfig.app.json`, une erreur de type volontaire :
  `export const clickCount: number = 'zero'`.

Ce n'est pas un fichier produit par le banc. Les sorties de tsc sur cette
fixture sont citées par les tests qui les relèvent.
