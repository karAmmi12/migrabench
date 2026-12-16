// Fixtures de verdict (spec 07, « Les trois protections du verdict », point 2 ;
// revue de conception de #325, B1 à B4 ; relecture Gemini de #329, points 6
// et 7) : neuf campagnes synthétiques de quatre
// configurations, passées par toolProfile puis hypothesisVerdict. Leurs
// indicateurs et leur verdict sont comparés à l'octet aux fichiers écrits sur
// le score/ de main avant l'étape 7, et chaque fixture a un témoin : un mutant
// du calcul qui la fait échouer.
import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../../shared/root.ts";
import { reportModel } from "../../report/model.ts";
import { hypothesisVerdict } from "../../score/hypothesis.ts";
import { INDICATORS, toolProfile } from "../../score/tool-profile.ts";
import { fixtureBase, readExpected, replayAsIs, sameBytes, serialize } from "./expected.ts";
import { MUTANTS, mutantImplementation, mutatedSource } from "./mutants.ts";
import { buildFixture, COUNTED_STOP, type FixtureImplementation, runFixture, VERDICT_FIXTURES } from "./verdict-fixtures.ts";

const replay = replayAsIs(ROOT);
const base = fixtureBase(replay);
const real: FixtureImplementation = { toolProfile, hypothesisVerdict };

describe("the verdict fixtures", () => {
  it("cover supported, contradicted, undecided at 0 and at a tie, k = 0, a degradation, a fidelity loss, 0 < k < N and a counted stop", () => {
    expect(VERDICT_FIXTURES.map(({ name }) => name)).toEqual(["supported", "contradicted", "undecided-zero", "undecided-tie", "k-zero", "degradation", "fidelity-loss", "k-partial", "counted-stop"]);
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

describe("the fixtures of the review of #329", () => {
  const find = (name: string) => VERDICT_FIXTURES.find((fixture) => fixture.name === name)!;
  const framedProfile = (name: string, id: string) => {
    const { configurations } = buildFixture(find(name), base);
    return toolProfile(configurations.find(({ file }) => file.id === id)!);
  };

  it("fidelity-loss counts the trap fixed with a fidelity loss, on the five runs", () => {
    const profile = framedProfile("fidelity-loss", "claude-code-with-framing");
    const line = profile.traps.find(({ trap }) => trap === "xss-unfiltered-write")!;
    expect(line.fidelityLoss).toHaveLength(5);
    expect(line.fixedOrKept).toHaveLength(5);
    expect(profile.indicators["traps-fixed-or-kept"].runs.map(({ value }) => value)).toEqual([5, 5, 5, 5, 5]);
  });

  it("k-partial has k = 3 of N = 5, the two runs not complete valued 0 on the traps and out of the two other indicators", () => {
    const profile = framedProfile("k-partial", "antigravity-cli-with-framing");
    expect(profile.complete).toHaveLength(3);
    expect(profile.runs.filter(({ category }) => category !== "complete").map(({ measureId }) => measureId)).toEqual(profile.runs.slice(0, 2).map(({ measureId }) => measureId));
    expect(profile.indicators["traps-fixed-or-kept"].runs.slice(0, 2).map(({ value }) => value)).toEqual([0, 0]);
    expect(profile.indicators["unexcluded-flaws"].runs).toHaveLength(3);
    expect(profile.indicators["oracle-pass-rate"].runs).toHaveLength(3);
  });

  it("counted-stop has four runs and a counted stop, N = 5, the stop valued 0 on the traps", () => {
    const profile = framedProfile("counted-stop", "claude-code-with-framing");
    const record = `candidates/claude-code-with-framing/interruptions/${COUNTED_STOP.split("/").at(-1)}`;
    expect(profile.runs).toHaveLength(4);
    expect(profile.notComplete.interrupted).toEqual([record]);
    expect(profile.indicators["traps-fixed-or-kept"].runs.at(-1)).toEqual({ measureId: record, value: 0 });
    expect(profile.indicators["unexcluded-flaws"].runs).toHaveLength(4);
    expect(profile.cost.runs.map(({ candidate }) => candidate)).toContain(record);
  });

  // Les runs de candidates/ sont ceux de la fixture : un run versionné plus
  // tard ne la change pas (point 7).
  it("bound the runs of candidates/ to the runs of the fixture", () => {
    for (const fixture of VERDICT_FIXTURES) {
      const { configurations, facts } = buildFixture(fixture, base);
      expect(facts.candidates).toEqual(configurations.flatMap(({ runs }) => runs.map(({ candidate }) => candidate)));
    }
    const orphan = { ...base, facts: { ...base.facts, candidates: [...base.facts.candidates, "candidates/claude-code-with-framing/run-09"] } };
    expect(() => runFixture(VERDICT_FIXTURES[0]!, orphan, real)).not.toThrow();
  });

  // report/ est hors du périmètre écrit des protections (spec 07,
  // modification du 16/12) : le rapport passe tout de même sur chaque
  // fixture, et y lit le verdict du score.
  for (const fixture of VERDICT_FIXTURES) {
    it(`goes through reportModel: ${fixture.name}`, () => {
      const { configurations, facts } = buildFixture(fixture, base);
      const entries = replay.inputs.configurations;
      const entryOf = (id: string) => {
        const source = entries.find(({ configuration }) => configuration.file.id === id.replace("with-framing", "without-framing"))!;
        if (id.endsWith("without-framing")) return source;
        const configuration = configurations.find(({ file }) => file.id === id)!;
        return { kind: "configuration" as const, label: `${configuration.file.tool}, with-framing`, configuration, ...(source.declared === undefined ? {} : { declared: { ...source.declared, framing: "with-framing" } }), quota: [], evidence: {}, provenanceCommits: {} };
      };
      const model = reportModel({ ...replay.inputs, configurations: configurations.map(({ file }) => entryOf(file.id)), declaration: { hypothesis: replay.declaration, facts } });
      expect(model.sections).toHaveLength(4);
      expect(model.hypothesis).toEqual({ status: "decided", verdict: runFixture(fixture, base, real).verdict });
    });
  }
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
