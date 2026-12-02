// L'étalonnage en CI doit rester interruptible par l'annulation du job (#108).
// Le processus d'entrée d'une étape `run` est le shell, qui ne transmet pas le
// SIGINT à la commande qu'il attend (vérifié en #71) : sans `exec`, l'étalonnage
// ne reçoit jamais le signal et GitHub tue l'arbre de processus sans rangement.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(new URL("../.github/workflows/calibration.yml", import.meta.url), "utf8");

describe("calibration workflow", () => {
  it("launches the calibration with exec, so the job cancellation reaches it", () => {
    expect(workflow).toMatch(/^ {8}run: exec npm run migrabench -- calibrate$/m);
    expect(workflow).not.toMatch(/^\s+run: npm run migrabench -- calibrate$/m);
  });
});
