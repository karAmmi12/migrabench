// Profils de la campagne AS-IS, identiques à l'octet à ceux du code d'avant
// l'étape 7 (spec 07, « Les trois protections du verdict », point 3 ; revue de
// conception de #325, C1 et C2). Un relevé propre au cadrage est donc absent
// du profil d'une configuration sans cadrage, jamais écrit vide.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { hypothesisVerdict, NoRunRefusal } from "../../score/hypothesis.ts";
import { toolProfile } from "../../score/tool-profile.ts";
import { MUTANTS, mutantImplementation } from "./mutants.ts";
import { AS_IS_CONFIGURATIONS, gitTree, PRE_STEP_7, type Provenance, readExpected, replayAsIs, sameBytes, serialize } from "./expected.ts";

const replay = replayAsIs(ROOT);
const provenance = JSON.parse(readExpected(ROOT, "provenance.json").toString("utf8")) as Provenance;

describe("the profiles of the AS-IS campaign", () => {
  it("were written on the score/ of main before step 7", () => {
    expect(provenance.preStep7).toBe(PRE_STEP_7);
    expect(provenance.scoreTree).toBe(gitTree(ROOT, `${PRE_STEP_7}:score`));
    // Écrits à un commit dont score/ est celui d'avant l'étape 7.
    expect(gitTree(ROOT, `${provenance.writtenAt}:score`)).toBe(provenance.scoreTree);
  });

  it("are the two configurations without framing, in this order", () => {
    expect(replay.profiles.map(({ configuration }) => configuration.id)).toEqual([...AS_IS_CONFIGURATIONS]);
  });

  for (const id of AS_IS_CONFIGURATIONS) {
    it(`are byte for byte the expected profile of ${id}`, () => {
      const profile = replay.profiles.find(({ configuration }) => configuration.id === id);
      sameBytes(readExpected(ROOT, `as-is/${id}.json`), serialize(profile), `The profile of ${id}`);
    });
  }

  // La campagne AS-IS n'a aucun run cadré : la règle du verdict n'y tourne
  // pas, d'où les fixtures de verdict (tests/verdict/verdict-fixtures.test.ts).
  it("do not decide the hypothesis: no run with framing", () => {
    expect(() => hypothesisVerdict(replay.declaration, replay.profiles, replay.facts)).toThrow(NoRunRefusal);
  });

  // Témoin (C2 ; relecture Gemini de #329, point 8) : un calcul faussé, un
  // piège conservé qui ne compte plus (mutant kept-not-counted de
  // tests/verdict/mutants.ts), fait échouer la comparaison du profil de
  // Claude Code, qui conserve deux pièges sur chaque run.
  it("fail the comparison when the computation of the profile is wrong", async () => {
    const [id] = AS_IS_CONFIGURATIONS;
    const configuration = replay.configurations.find(({ file }) => file.id === id)!;
    const dir = mkdtempSync(join(tmpdir(), "mb-as-is-mutant-"));
    try {
      const mutated = await mutantImplementation(ROOT, MUTANTS["kept-not-counted"]!, { toolProfile, hypothesisVerdict }, dir);
      expect(() => sameBytes(readExpected(ROOT, `as-is/${id}.json`), serialize(toolProfile(configuration)), "real")).not.toThrow();
      expect(() => sameBytes(readExpected(ROOT, `as-is/${id}.json`), serialize(mutated.toolProfile(configuration)), "witness")).toThrow("witness differs from its expected file");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
