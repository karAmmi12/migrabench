// Configuration d'ESLint du banc pour la porte d'analyse statique
// (gates/eslint.ts, ADR 0009, #138), seule configuration lue : la porte lance
// ESLint avec `--no-config-lookup --config` sur ce fichier. Les fichiers
// ignorés sont ceux d'ESLint par défaut, `**/node_modules/` et `.git/` :
// aucun champ `ignores` ici.
//
// Règles, toutes en erreur :
// - `no-eval`, règle de base d'ESLint (décision de Karim du 01/12) :
//   `security/detect-eval-with-expression` ne prend pas `eval("…")` ;
// - les règles de la configuration `recommended` d'eslint-plugin-security ;
// - `no-unsanitized/method` et `no-unsanitized/property` ;
// - `react/no-danger`.
// Les fichiers TypeScript sont lus par @typescript-eslint/parser, sans
// information de type (décision de Karim du 01/12).
//
// Fichiers analysés : on n'écarte jamais un fichier sur un critère que le
// candidat contrôle (décision de Karim du 01/12, #180). L'extension est donc
// reconnue sans tenir compte de la casse (`evil.JS`), par des fonctions : un
// motif d'ESLint est sensible à la casse. Un fichier sans extension dont la
// première ligne est un shebang qui nomme node est analysé aussi, et lu comme
// un `.js`.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import tsParser from "@typescript-eslint/parser";
import noUnsanitized from "eslint-plugin-no-unsanitized";
import react from "eslint-plugin-react";
import security from "eslint-plugin-security";

export const RULES = {
  "no-eval": "error",
  ...Object.fromEntries(Object.keys(security.configs.recommended.rules).map((rule) => [rule, "error"])),
  "no-unsanitized/method": "error",
  "no-unsanitized/property": "error",
  "react/no-danger": "error",
};

const withExtension = (...extensions) => (filePath) => extensions.includes(extname(filePath).toLowerCase());

// Large exprès : `#!/usr/bin/env -S NODE_ENV=production node` et `nodejs`
// comptent. Un nom qui finit par un point n'a pas d'extension non plus. Une
// erreur de lecture remonte : ESLint s'arrête, la porte est `errored`.
const NODE_SHEBANG = /^\uFEFF?#![^\n]*node/;
const isNodeScript = (filePath) => ["", "."].includes(extname(filePath)) && NODE_SHEBANG.test(readFileSync(filePath, "utf8"));

export default [
  {
    files: [withExtension(".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"), isNodeScript],
    plugins: { security, "no-unsanitized": noUnsanitized, react },
    languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
    // Version de React posée : `detect` chargerait le React du candidat.
    settings: { react: { version: "19.0" } },
    rules: RULES,
  },
  { files: [withExtension(".cjs")], languageOptions: { sourceType: "commonjs" } },
  { files: [withExtension(".ts", ".tsx", ".mts", ".cts")], languageOptions: { parser: tsParser } },
];
