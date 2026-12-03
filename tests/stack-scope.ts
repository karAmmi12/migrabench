// Quels tests touchent la vraie pile (#209). `npm test` ne reconstruit la pile
// et ne prend le verrou du banc que si les fichiers lancés en ont besoin
// (scripts/test.ts) : un fichier du projet `stack`, ou d'un projet à ordre
// propre de vitest.config.ts. Tous les autres sont du projet `pure`, que garde
// tests/pure-guard.setup.ts.
//
// Liste explicite : un fichier qui joint la pile s'y ajoute ; un fichier qui
// l'utilise sans y être échoue (garde), il ne passe pas inaperçu.

// Dossiers et fichiers de tests/ qui lancent Docker ou joignent la pile.
export const STACK_TESTS: string[] = [
  "tests/seam-a/**/*.test.ts",
  "tests/browser-cdp-gateway-stack.test.ts",
  "tests/browser-playwright-gateway-stack.test.ts",
  "tests/browser-listening-ports-stack.test.ts",
  "tests/bench-browser-unreachable-stack.test.ts",
  "tests/gates/accessibility-census.test.ts",
  "tests/gates/audit-stack.test.ts",
  "tests/gates/eslint-stack.test.ts",
  "tests/gates/tsc-stack.test.ts",
  "tests/oracle/browser-versions.test.ts",
  "tests/oracle/default-prevented.test.ts",
  "tests/oracle/dialogs.test.ts",
  "tests/oracle/editable-fields.test.ts",
  "tests/oracle/lock.test.ts",
  "tests/oracle/occurrences.test.ts",
  "tests/oracle/receipt.test.ts",
  "tests/score/legacy-audit-stack.test.ts",
  "tests/runner/candidate-usage-probe.test.ts",
];

// Ports publiés par docker-compose.yml sur 127.0.0.1 : legacy, archivage,
// passerelles du navigateur (Playwright, CDP).
export const STACK_PORTS = [8080, 8090, 8095, 8096];
