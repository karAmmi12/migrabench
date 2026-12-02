// Projet `pure` réduit à ses sondes, pour tests/pure-guard.test.ts (#209) :
// mêmes fichiers de garde que le vrai projet, aucun globalSetup.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "pure-probe",
    include: ["*.probe.ts"],
    setupFiles: [new URL("../../pure-guard.setup.ts", import.meta.url).pathname],
  },
});
