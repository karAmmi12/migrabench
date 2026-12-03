// Phases d'une mesure (runner/phase-tracker.ts) : une cause qui arrête la
// mesure ferme la phase en cours. Démon Docker muet (#118) : une panne de la
// pile déjà établie, dont le banc ne faisait plus que relever les sorties,
// reste la sienne (spec de l'étape 3, « Classement »).
import { describe, expect, it } from "vitest";
import { startPhases } from "../../runner/phase-tracker.ts";
import { type PhaseRecord, verdict } from "../../runner/verdict.ts";

function oracleStopped(cause: "interrupted" | "docker-unresponsive", established: boolean) {
  const phases: PhaseRecord[] = [];
  const tracker = startPhases(phases);
  tracker.open("oracle");
  if (established) tracker.establish("stack-down-while-candidate", "legacy is down: not running");
  const placed = tracker.stop(cause, "evidence");
  return { placed, phase: phases[0]!, tracker, phases };
}

describe("stopping the phases", () => {
  it.each(["interrupted", "docker-unresponsive"] as const)("closes the current phase with the cause, %s", (cause) => {
    const { placed, phase } = oracleStopped(cause, false);
    expect(placed).toBe(true);
    expect(phase).toMatchObject({ name: "oracle", outcome: cause, detail: "evidence" });
  });

  it("keeps a stack failure already established when the daemon turns mute, the cause left to the closing", () => {
    const { placed, phase, tracker, phases } = oracleStopped("docker-unresponsive", true);
    expect(placed).toBe(false);
    expect(phase).toMatchObject({ outcome: "stack-down-while-candidate", detail: "legacy is down: not running" });
    tracker.open("closing")("docker-unresponsive", {}, "evidence");
    expect(verdict(phases).verdict).toEqual({ category: "stack-down-while-candidate", reason: "stack-down-while-candidate" });
  });

  it("lets an interruption pass before it", () => {
    const { placed, phase } = oracleStopped("interrupted", true);
    expect(placed).toBe(true);
    expect(phase.outcome).toBe("interrupted");
  });
});
