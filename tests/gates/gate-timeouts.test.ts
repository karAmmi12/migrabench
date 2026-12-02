// Délais des portes vérifiés contre la référence (#100, spec de l'étape 4,
// « Registre, contexte et ordre ») : chaque délai de conception vaut au moins
// le multiple des délais (5) fois la durée relevée en CI sur le candidat de
// référence, qui présente tous les écrans du legacy. Un délai trop court est
// relevé, jamais abaissé. Mesure : tests/fixtures/ci46787663351/PROVENANCE.md.
import { describe, expect, it } from "vitest";
import { GATES, GATES_PHASE_TIMEOUT_MS } from "../../gates/registry.ts";
import { DECLARED_MULTIPLES } from "../../runner/calibration.ts";
import { readJsonFixture } from "../real-fixtures.ts";

interface Measured {
  phases: { name: string; durationMs: number }[];
  gateTimings: { gate: string; durationMs: number }[];
}

const REFERENCE = readJsonFixture<Measured>("ci46787663351/results/diagnostic/20261202T013122Z-4658b8a-reference-candidate/measure.json");
const MULTIPLE = DECLARED_MULTIPLES.timeouts;

describe("gate timeouts against the reference candidate measured in CI", () => {
  it("has a duration for every gate of the registry", () => {
    expect(REFERENCE.gateTimings.map(({ gate }) => gate)).toEqual(GATES.map(({ name }) => name));
  });

  it.each(GATES.map((gate) => [gate.name, gate.timeoutMs] as const))("gives gate %s a timeout of at least %i ms, 5 times its duration", (name, timeoutMs) => {
    const { durationMs } = REFERENCE.gateTimings.find(({ gate }) => gate === name)!;
    expect(timeoutMs).toBeGreaterThanOrEqual(MULTIPLE * durationMs);
  });

  it("gives the gates phase a timeout of at least 5 times its duration", () => {
    const gates = REFERENCE.phases.find(({ name }) => name === "gates")!;
    expect(GATES_PHASE_TIMEOUT_MS).toBeGreaterThanOrEqual(MULTIPLE * gates.durationMs);
  });
});
