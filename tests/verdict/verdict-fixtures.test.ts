// Fixtures de verdict (spec 07, « Les trois protections du verdict », point 2 ;
// revue de conception de #325, B1 à B4) : six campagnes synthétiques de quatre
// configurations, passées par toolProfile puis hypothesisVerdict. Leurs
// indicateurs et leur verdict sont comparés à l'octet aux fichiers écrits sur
// le score/ de main avant l'étape 7, et chaque fixture a un témoin : un mutant
// du calcul qui la fait échouer.
import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../../shared/root.ts";
import { hypothesisVerdict } from "../../score/hypothesis.ts";
import { INDICATORS, toolProfile } from "../../score/tool-profile.ts";
import { fixtureBase, readExpected, replayAsIs, sameBytes, serialize } from "./expected.ts";
import { MUTANTS, mutantImplementation, mutatedSource } from "./mutants.ts";
import { type FixtureImplementation, runFixture, VERDICT_FIXTURES } from "./verdict-fixtures.ts";

const replay = replayAsIs(ROOT);
const base = fixtureBase(replay);
const real: FixtureImplementation = { toolProfile, hypothesisVerdict };

describe("the verdict fixtures", () => {
  it("cover supported, contradicted, undecided at 0 and at a tie, k = 0 and a degradation", () => {
    expect(VERDICT_FIXTURES.map(({ name }) => name)).toEqual(["supported", "contradicted", "undecided-zero", "undecided-tie", "k-zero", "degradation"]);
  });

  for (const fixture of VERDICT_FIXTURES) {
    describe(fixture.name, () => {
      const result = runFixture(fixture, base, real);

      it("has four configurations of N = 5, from the real runs without framing", () => {
        expect(result.configurations.map(({ id }) => id)).toEqual(["claude-code-without-framing", "antigravity-cli-without-framing", "claude-code-with-framing", "antigravity-cli-with-framing"]);
        expect(result.configurations.map(({ n }) => n)).toEqual([5, 5, 5, 5]);
        expect(replay.profiles.map(({ indicators }) => indicators)).toEqual(result.configurations.slice(0, 2).map(({ indicators }) => indicators));
      });

      it(`is ${fixture.outcome}, with the counted indicators written by hand`, () => {
        expect(result.verdict.outcome).toBe(fixture.outcome);
        expect(result.verdict.framing.counted).toEqual(fixture.counted.framing);
        expect(result.verdict.tool.counted).toEqual(fixture.counted.tool);
        for (const id of INDICATORS) {
          const gap = result.verdict.framing.indicators[id];
          const higher = fixture.framingHigher?.[id];
          expect(gap.status === "gap" ? gap.higher : undefined).toBe(higher);
        }
      });

      it("is byte for byte its expected file", () => {
        sameBytes(readExpected(ROOT, `fixtures/${fixture.name}.json`), serialize(result), `Fixture ${fixture.name}`);
      });
    });
  }

  it("k = 0 leaves the two indicators of complete runs not evaluable, and the traps at 0 over N", () => {
    const result = runFixture(VERDICT_FIXTURES.find(({ name }) => name === "k-zero")!, base, real);
    const framed = result.configurations.find(({ id }) => id === "antigravity-cli-with-framing")!;
    expect(framed.k).toBe(0);
    expect(framed.indicators["traps-fixed-or-kept"].runs.map(({ value }) => value)).toEqual([0, 0, 0, 0, 0]);
    expect(result.verdict.tool.indicators["unexcluded-flaws"]).toEqual({ status: "not-evaluable" });
    expect(result.verdict.tool.indicators["oracle-pass-rate"]).toEqual({ status: "not-evaluable" });
  });
});

describe("the witnesses of the verdict fixtures", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  it("are mutants whose text is found once in the score", () => {
    for (const mutant of Object.values(MUTANTS)) expect(() => mutatedSource(ROOT, mutant)).not.toThrow();
    expect(() => mutatedSource(ROOT, { file: "score/hypothesis.ts", from: "no such text", to: "" })).toThrow("the witness is not evaluable");
  });

  it("name mutants, and every mutant is the witness of a fixture", () => {
    expect(VERDICT_FIXTURES.flatMap(({ witnesses }) => witnesses.map(({ mutant }) => mutant)).toSorted()).toEqual(Object.keys(MUTANTS).toSorted());
    for (const { witnesses } of VERDICT_FIXTURES) expect(witnesses.length).toBeGreaterThan(0);
  });

  for (const fixture of VERDICT_FIXTURES) {
    for (const witness of fixture.witnesses) {
      it(`fail ${fixture.name} under the mutant ${witness.mutant}`, async () => {
        const mutant = MUTANTS[witness.mutant];
        if (mutant === undefined) throw new Error(`No mutant ${witness.mutant}`);
        const dir = mkdtempSync(join(tmpdir(), "mb-mutant-"));
        dirs.push(dir);
        const implementation = await mutantImplementation(ROOT, mutant, real, dir);
        if (witness.throws !== undefined) {
          expect(() => runFixture(fixture, base, implementation)).toThrow(witness.throws);
          return;
        }
        // Le calcul muté va à son terme : la fixture échoue par ses octets.
        const mutated = serialize(runFixture(fixture, base, implementation));
        expect(() => sameBytes(readExpected(ROOT, `fixtures/${fixture.name}.json`), mutated, fixture.name)).toThrow(`${fixture.name} differs from its expected file`);
      });
    }
  }
});
