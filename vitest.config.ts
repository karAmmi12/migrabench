import { configDefaults, defineConfig } from "vitest/config";
import { STACK_TESTS } from "./tests/stack-scope.ts";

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
// Les deux piles démarrées ensemble (#311) : la pile de mesure, la pile
// fournie et une passerelle. Son propre groupe, le dernier : il ne tourne
// qu'avec MIGRABENCH_PROVIDED_STACK_TESTS=1.
const TWO_STACKS = "tests/provided-stack/two-stacks.test.ts";

// Ordre des groupes : pure et stack, puis BENCH_TOOLS, FOREIGN_STACK, RUNNER_ERRORS,
// INTERRUPTED, INTERRUPTED_CALIBRATION, LEGACY_RESTART, LEGACY_COPY_BUILD et TWO_STACKS. Aucun en 0 : avec un seul worker (runner de la CI), Vitest range les fichiers d'un
// projet en groupOrder 0 dans un groupe séquentiel placé après tous les autres
// (groupSpecs de Vitest 5), et pure et stack passeraient en dernier (#67).

// Projets qui touchent la pile : `npm test` prend le verrou du banc et
// reconstruit la pile pour eux (scripts/test.ts, #209). Leur globalSetup :
// refus de tout Vitest lancé hors de `npm test` (#163), puis le marqueur du
// Seam A, tiré une fois par exécution (#67).
const STACK_SETUP = ["tests/bench-lock-held.setup.ts", "tests/seam-a-marker.setup.ts"];
const SPECIAL = [BENCH_TOOLS, FOREIGN_STACK, RUNNER_ERRORS, INTERRUPTED, INTERRUPTED_CALIBRATION, LEGACY_RESTART, LEGACY_COPY_BUILD, TWO_STACKS];
const stack = (name: string, include: string[], groupOrder: number, exclude: string[] = configDefaults.exclude) => ({
  extends: true as const,
  test: { name, include, exclude, globalSetup: STACK_SETUP, sequence: { groupOrder } },
});

export default defineConfig({
  test: {
    projects: [
      // Sans pile ni verrou du banc (#209) : tout ce qui n'est pas dans
      // STACK_TESTS ni dans un groupe à ordre propre. Garde : tests/pure-guard.setup.ts.
      { extends: true, test: { name: "pure", include: ["tests/**/*.test.ts"], exclude: [...configDefaults.exclude, ...STACK_TESTS, ...SPECIAL], setupFiles: ["tests/pure-guard.setup.ts"], sequence: { groupOrder: 1 } } },
      stack("stack", STACK_TESTS, 1, [...configDefaults.exclude, ...SPECIAL]),
      stack("bench-tools", [BENCH_TOOLS], 2),
      stack("foreign-stack", [FOREIGN_STACK], 3),
      stack("runner-errors", [RUNNER_ERRORS], 4),
      stack("interrupted", [INTERRUPTED], 5),
      stack("interrupted-calibration", [INTERRUPTED_CALIBRATION], 6),
      stack("legacy-restart", [LEGACY_RESTART], 7),
      stack("legacy-copy-build", [LEGACY_COPY_BUILD], 8),
      stack("two-stacks", [TWO_STACKS], 9),
    ],
  },
});
