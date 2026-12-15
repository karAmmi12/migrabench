// Profils de la campagne AS-IS, identiques à l'octet à ceux du code d'avant
// l'étape 7 (spec 07, « Les trois protections du verdict », point 3 ; revue de
// conception de #325, C1 et C2). Un relevé propre au cadrage est donc absent
// du profil d'une configuration sans cadrage, jamais écrit vide.
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { hypothesisVerdict, NoRunRefusal } from "../../score/hypothesis.ts";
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

  // Témoin (C2) : un octet changé fait échouer la comparaison.
  it("fail the comparison when one byte changes", () => {
    const [id] = AS_IS_CONFIGURATIONS;
    const expected = readExpected(ROOT, `as-is/${id}.json`);
    const actual = serialize(replay.profiles[0]);
    expect(() => sameBytes(expected, actual, "witness")).not.toThrow();
    const index = actual.indexOf('"traps-fixed-or-kept"');
    expect(index).toBeGreaterThan(0);
    const changed = Buffer.from(expected);
    // Le premier chiffre après la valeur de l'indicateur des pièges.
    const digit = changed.indexOf("5", index);
    changed[digit] = "6".charCodeAt(0);
    expect(() => sameBytes(changed, actual, "witness")).toThrow(`witness differs from its expected file at byte ${digit}`);
  });
});
