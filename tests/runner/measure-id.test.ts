// Identifiant de la mesure (spec de l'étape 3, « Contenu de measure.json ») :
// <horodatage>-<commit court>-<nom du candidat>, suivi en CI de
// -ci<identifiant>.<tentative>-<rang> (#217).
import { describe, expect, it } from "vitest";
import { measureId } from "../../runner/measure-id.ts";

const STARTED_AT = new Date("2026-11-23T09:05:07.123Z");
const COMMIT = "454fb76a1b2c3d4e5f60718293a4b5c6d7e8f901";

describe("measureId", () => {
  it("names a fixture candidate by its path under fixtures/", () => {
    expect(measureId(STARTED_AT, COMMIT, "fixtures/reference-candidate", {})).toBe(
      "20261123T090507Z-454fb76-reference-candidate",
    );
  });

  it("replaces the slashes of a nested candidate path with dashes", () => {
    expect(measureId(STARTED_AT, COMMIT, "candidates/run-3/agent-a", {})).toBe("20261123T090507Z-454fb76-run-3-agent-a");
  });

  it("ignores a trailing slash", () => {
    expect(measureId(STARTED_AT, COMMIT, "fixtures/reference-candidate/", {})).toBe(
      "20261123T090507Z-454fb76-reference-candidate",
    );
  });

  it("refuses a candidate outside candidates/ and fixtures/", () => {
    expect(() => measureId(STARTED_AT, COMMIT, "oracle", {})).toThrow(/candidates\/ or fixtures\//);
    expect(() => measureId(STARTED_AT, COMMIT, "fixtures/../oracle", {})).toThrow(/candidates\/ or fixtures\//);
  });

  // Les deux exécutions homonymes de #217 : même seconde, même commit, même
  // candidat, au commit 1a28b98.
  it("names two CI runs started the same second differently, by their run, attempt and rank", () => {
    const startedAt = new Date("2026-12-02T23:46:21Z");
    const id = (env: Record<string, string>) => measureId(startedAt, "1a28b98", "fixtures/reference-candidate", { GITHUB_ACTIONS: "true", ...env });

    expect(id({ GITHUB_RUN_ID: "46997382438" })).toBe("20261202T234621Z-1a28b98-reference-candidate-ci46997382438.1-1");
    expect(id({ GITHUB_RUN_ID: "46997390560" })).toBe("20261202T234621Z-1a28b98-reference-candidate-ci46997390560.1-1");
    expect(id({ GITHUB_RUN_ID: "46997390560", GITHUB_RUN_ATTEMPT: "2", ORACLE_CI_RANK: "3" })).toMatch(/-ci46997390560\.2-3$/);
  });

  it("refuses a CI environment without a run identifier", () => {
    expect(() => measureId(STARTED_AT, COMMIT, "fixtures/reference-candidate", { GITHUB_ACTIONS: "true" })).toThrow("GITHUB_RUN_ID");
  });
});
