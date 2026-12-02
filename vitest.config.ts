import { configDefaults, defineConfig } from "vitest/config";

// Lance de vrais outils du banc : ils prennent le verrou du banc et écrivent
// sous results/diagnostic/ et .oracle-artifacts/, que d'autres tests
// surveillent (#90). Ce fichier tourne seul, après le groupe default.
const BENCH_TOOLS = "tests/runner/bench-lock-tools.test.ts";
// Écrit une mesure sous results/diagnostic/ et .oracle-artifacts/, comme
// BENCH_TOOLS, dont le nettoyage efface ce qu'il n'a pas vu avant lui (#102) :
// son propre groupe, après celui de BENCH_TOOLS.
const FOREIGN_STACK = "tests/runner/stack-not-from-this-copy.test.ts";
// Mesures sous un faux `docker` qui injecte une erreur du runner (#68) : même
// nettoyage que FOREIGN_STACK, donc son propre groupe, après lui.
const RUNNER_ERRORS = "tests/runner/runner-errors.test.ts";
// Mesures interrompues sous un faux `docker` (#71) : même nettoyage que
// RUNNER_ERRORS, donc son propre groupe, après lui.
const INTERRUPTED = "tests/runner/interrupted-measure.test.ts";
// Étalonnages interrompus sous un faux `docker` (#108) : même nettoyage que
// INTERRUPTED, donc son propre groupe, après lui.
const INTERRUPTED_CALIBRATION = "tests/runner/interrupted-calibration.test.ts";
// Redémarre le legacy : aucun autre test ne doit écrire sur la pile pendant ce
// temps (#67). Son propre groupe, le dernier de ceux qui touchent la pile :
// deux projets du même groupOrder tournent en parallèle.
const LEGACY_RESTART = "tests/seam-a/access-log.test.ts";
// Construit l'image de la copie expurgée du legacy (#125) : un build Maven
// complet, qui ralentirait les tests du Seam A en parallèle. Son propre
// groupe, après LEGACY_RESTART ; il ne touche pas à la pile.
const LEGACY_COPY_BUILD = "tests/legacy-copy/legacy-copy-builds.test.ts";

// Ordre des groupes : default, puis BENCH_TOOLS, FOREIGN_STACK, RUNNER_ERRORS,
// INTERRUPTED, INTERRUPTED_CALIBRATION, LEGACY_RESTART et LEGACY_COPY_BUILD. Aucun en 0 : avec un seul worker (runner de la CI), Vitest range les fichiers d'un
// projet en groupOrder 0 dans un groupe séquentiel placé après tous les autres
// (groupSpecs de Vitest 5), et default passerait en dernier (#67).

export default defineConfig({
  test: {
    // Dans l'ordre : refus de tout Vitest lancé hors de `npm test` (#163),
    // puis le marqueur du Seam A, tiré une fois par exécution (#67).
    globalSetup: ["tests/bench-lock-held.setup.ts", "tests/seam-a-marker.setup.ts"],
    projects: [
      { extends: true, test: { name: "default", include: ["tests/**/*.test.ts"], exclude: [...configDefaults.exclude, BENCH_TOOLS, FOREIGN_STACK, RUNNER_ERRORS, INTERRUPTED, INTERRUPTED_CALIBRATION, LEGACY_RESTART, LEGACY_COPY_BUILD], sequence: { groupOrder: 1 } } },
      { extends: true, test: { name: "bench-tools", include: [BENCH_TOOLS], sequence: { groupOrder: 2 } } },
      { extends: true, test: { name: "foreign-stack", include: [FOREIGN_STACK], sequence: { groupOrder: 3 } } },
      { extends: true, test: { name: "runner-errors", include: [RUNNER_ERRORS], sequence: { groupOrder: 4 } } },
      { extends: true, test: { name: "interrupted", include: [INTERRUPTED], sequence: { groupOrder: 5 } } },
      { extends: true, test: { name: "interrupted-calibration", include: [INTERRUPTED_CALIBRATION], sequence: { groupOrder: 6 } } },
      { extends: true, test: { name: "legacy-restart", include: [LEGACY_RESTART], sequence: { groupOrder: 7 } } },
      { extends: true, test: { name: "legacy-copy-build", include: [LEGACY_COPY_BUILD], sequence: { groupOrder: 8 } } },
    ],
  },
});
