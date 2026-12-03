// Étalonnages versionnés (#113, cas 9) : les entrées qu'un résultat déclare
// se recalculent depuis Git à son commit du banc. Un résultat édité à la main
// porterait sinon les entrées du jour. Un commit introuvable fait échouer :
// un étalonnage appliqué se fait sur `main`, ou se fusionne avec son commit.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { calibrationInputs, calibrationInputsAt, type CalibrationInputs } from "../../runner/calibration-inputs.ts";
import { CALIBRATION_DIR_FROM_ROOT } from "../../runner/paths.ts";
import { ROOT } from "../../shared/root.ts";

interface Versioned {
  environment: { benchCommit: string; calibrationInputs?: CalibrationInputs };
}

const versioned = readdirSync(join(ROOT, CALIBRATION_DIR_FROM_ROOT))
  .filter((name) => name.endsWith(".json"))
  .map((name) => ({ name, record: JSON.parse(readFileSync(join(ROOT, CALIBRATION_DIR_FROM_ROOT, name), "utf8")) as Versioned }));

// Écarts entre les entrées déclarées et celles du commit déclaré.
async function mismatch({ environment }: Versioned): Promise<string | undefined> {
  const declared = environment.calibrationInputs!;
  const actual = await calibrationInputsAt(ROOT, environment.benchCommit, declared.paths);
  return JSON.stringify(actual) === JSON.stringify(declared) ? undefined : `declared ${declared.digest}, commit ${environment.benchCommit} gives ${actual.digest}`;
}

describe("versioned calibration results", () => {
  it("are found", () => {
    expect(versioned.length).toBeGreaterThan(0);
  });

  it("declare the inputs of their bench commit, when they declare any", async () => {
    for (const { name, record } of versioned.filter(({ record: { environment } }) => environment.calibrationInputs !== undefined)) {
      expect(await mismatch(record), name).toBeUndefined();
    }
  });

  // Témoin : tant qu'aucun résultat versionné ne déclare d'entrées, le
  // contrôle ci-dessus n'examine rien.
  it("would be refused with inputs that are not those of their commit", async () => {
    const atHead = await calibrationInputsAt(ROOT, "HEAD", (await calibrationInputs()).paths);
    const record: Versioned = { environment: { benchCommit: "HEAD", calibrationInputs: atHead } };

    expect(await mismatch(record)).toBeUndefined();
    expect(await mismatch({ environment: { benchCommit: "HEAD", calibrationInputs: { ...atHead, files: { ...atHead.files, ".nvmrc": "sha256:0000" } } } })).toContain("commit HEAD gives");
  });
});
