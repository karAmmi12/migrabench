// L'étalonnage en CI doit rester interruptible par l'annulation du job (#108).
// Le processus d'entrée d'une étape `run` est le shell, qui ne transmet pas le
// SIGINT à la commande qu'il attend (vérifié en #71) : sans `exec`, l'étalonnage
// ne reçoit jamais le signal et GitHub tue l'arbre de processus sans rangement.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CALIBRATION_PLAN } from "../runner/calibration-assembly.ts";

const workflow = readFileSync(new URL("../.github/workflows/calibration.yml", import.meta.url), "utf8");

// Bloc YAML d'un job : de `  <id>:` jusqu'au job suivant.
function job(id: string): string {
  const start = workflow.indexOf(`\n  ${id}:\n`);
  if (start === -1) throw new Error(`No job ${id} in calibration.yml`);
  const rest = workflow.slice(start + 1).split("\n").slice(1);
  const end = rest.findIndex((line) => /^ {2}\S/.test(line));
  return rest.slice(0, end === -1 ? undefined : end).join("\n");
}

describe("calibration workflow", () => {
  it("launches the calibration with exec, so the job cancellation reaches it", () => {
    expect(workflow).toMatch(/^ {8}run: exec npm run migrabench -- calibrate --part \$\{\{ matrix\.part \}\}$/m);
    expect(workflow).not.toMatch(/^\s+run: npm run migrabench -- calibrate --part/m);
  });

  // #89 : les relevés se répartissent sur un job par partie du plan déclaré.
  it("runs one job per part of the declared plan, none cancelled by the failure of another", () => {
    const parts = Array.from({ length: CALIBRATION_PLAN.parts }, (_, index) => index + 1);
    expect(job("calibration-part")).toContain(`part: [${parts.join(", ")}]`);
    expect(job("calibration-part")).toContain("fail-fast: false");
    // Le rang distingue les identifiants des mesures sous charge de chaque job.
    expect(job("calibration-part")).toContain("ORACLE_CI_RANK: ${{ matrix.part }}");
  });

  // L'assemblage garde l'id `calibration` : c'est le job que cherche
  // scripts/ci-scope.ts. Il tourne même si une partie échoue, pour refuser en
  // rouge au lieu d'être ignoré, et ne prend que les parties de sa tentative.
  it("assembles the parts of its own attempt in the calibration job, even when a part failed", () => {
    const assembly = job("calibration");
    expect(assembly).toContain("needs: [changes, calibration-part]");
    expect(assembly).toContain("if: ${{ !cancelled() && needs.changes.outputs.calibration == 'true' }}");
    expect(assembly).toContain("pattern: calibration-part-*-${{ github.run_attempt }}");
    expect(assembly).toContain("npm run migrabench -- calibrate --assemble");
    expect(job("calibration-part")).toContain("name: calibration-part-${{ matrix.part }}-${{ github.run_attempt }}");
  });

  // Revue de #89 : les noms d'artefacts d'une exécution sont uniques, une
  // nouvelle tentative a donc les siens.
  it("names every artifact with the attempt", () => {
    const names = [...workflow.matchAll(/^ {10}name: (calibration\S*.*)$/gm)].map((match) => match[1]!);
    expect(names).toHaveLength(3);
    for (const name of names) expect(name).toContain("${{ github.run_attempt }}");
  });

  // Une partie seule n'a pas à pouvoir être versionnée (cas 5).
  it("publishes from a part job nothing under results/calibration/", () => {
    expect(job("calibration-part")).not.toContain("results/calibration/");
  });
});
