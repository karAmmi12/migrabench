// La marge de mémoire avec les images du kit (#316, revue de conception, cas
// 9, validée par Karim le 30/12) : le pire des relevés compte, et un relevé
// d'autres images que celles du kit est refusé.
//
// Les relevés sont des copies du vrai fixtures/provided-stack/memory.json
// (commit 4a366923), fait sur d'autres images que celles du kit : `images` y
// est remplacé par celles du kit, puis change le seul champ que le test nomme.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { imagesProblem, marginBytes, type MemoryReading, READINGS, worstMargin } from "../../scripts/provided-stack-margin.ts";
import { ROOT } from "../../shared/root.ts";

const json = (path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
const real = json("fixtures/provided-stack/memory.json") as MemoryReading;
const { application, archive } = json("prompts/framing/provided-stack-images.json") as { application: string; archive: string };
const kit = { images: { application, archive }, limits: json("prompts/framing/provided-stack.json").limits as MemoryReading["limits"] };
const TRIAL_SYSTEM = (json("fixtures/provided-stack/memory-trial-limits.json") as MemoryReading).vm.systemBytes;

const reading = (rank: number, change: (copy: MemoryReading) => void = () => undefined): MemoryReading => {
  const copy = structuredClone({ ...real, images: kit.images, at: `2026-12-15T22:5${rank}:00.000Z` });
  change(copy);
  return copy;
};
const three = (change: (copy: MemoryReading) => void = () => undefined) => [reading(1), reading(2), reading(3, change)];

describe("the memory margin of the provided stack", () => {
  it("is the VM less the three limits, the peak of the gateway and the system", () => {
    // Valeurs de la revue de conception de #316, calculées à part.
    expect(marginBytes(reading(1))).toBe(340_513_095);
    expect(marginBytes(reading(1, (copy) => (copy.vm.systemBytes = TRIAL_SYSTEM)))).toBe(179_816_530);
  });

  it("keeps the worst reading, wherever it is", () => {
    const worse = reading(2, (copy) => (copy.vm.systemBytes = TRIAL_SYSTEM));
    expect(worstMargin([worse, reading(1), reading(3)], kit)).toEqual({ ok: true, marginBytes: 179_816_530, at: worse.at });
    expect(worstMargin([reading(1), reading(3), worse], kit)).toMatchObject({ marginBytes: 179_816_530 });
  });

  it("refuses a margin that is null or negative", () => {
    for (const extra of [0, 1]) {
      const result = worstMargin(three((copy) => (copy.vm.systemBytes += 340_513_095 + extra)), kit);
      expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("margin") });
    }
  });

  it("refuses readings of other images, limits, trees or commits, with a stop for memory or a 5xx answer", () => {
    const changes: [string, (copy: MemoryReading) => void][] = [
      ["application", (copy) => (copy.images = real.images)],
      ["limits", (copy) => (copy.limits.archive.memoryBytes += 1)],
      ["modified tree", (copy) => (copy.treeClean = false)],
      ["commits", (copy) => (copy.benchCommit = "0".repeat(40))],
      ["killed", (copy) => (copy.oomKilled = { application: true, archive: false })],
      ["5xx", (copy) => (copy.statuses = { ...copy.statuses, "503": 1 })],
      ["no answer", (copy) => (copy.statuses = {})],
    ];
    for (const [what, change] of changes) expect(worstMargin(three(change), kit), what).toMatchObject({ ok: false, reason: expect.stringContaining(what) });
  });

  it(`needs ${READINGS} distinct readings: fewer is not evaluable`, () => {
    expect(worstMargin([], kit).ok).toBe(false);
    expect(worstMargin([reading(1), reading(2)], kit).ok).toBe(false);
    expect(worstMargin([reading(1), reading(1), reading(1)], kit).ok).toBe(false);
  });
});

describe("the images the readings are of", () => {
  it("are those the kit pins", () => {
    expect(imagesProblem(kit.images, kit.images)).toBeUndefined();
    expect(imagesProblem(real.images, kit.images)).toContain(real.images.application);
    expect(imagesProblem({ application, archive: undefined }, kit.images)).toContain("archive");
  });

  // Le script ne se lance pas dans un test : Docker. Le contrôle y précède
  // l'arrêt de la pile de mesure.
  it("are checked by the script before it stops the measure stack", () => {
    const script = readFileSync(join(ROOT, "scripts/provided-stack-memory.ts"), "utf8");
    const [check, stop] = [script.indexOf("imagesProblem(frozen"), script.indexOf('docker("compose", "stop")')];
    expect(check).toBeGreaterThan(0);
    expect(stop).toBeGreaterThan(check);
  });
});
