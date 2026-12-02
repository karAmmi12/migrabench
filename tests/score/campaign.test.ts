// Campagne et relevés bruités (spec de l'étape 5, « Campagne et relevés
// bruités », ADR 0011, #200 ; revue de conception validée par Karim le 03/12).
import { describe, expect, it } from "vitest";
import { medianAgainstInterval } from "../../score/campaign.ts";

describe("a tool median against the reference interval", () => {
  const interval = { min: 160, max: 180 };

  it("is equal inside the closed interval, bounds included", () => {
    expect(medianAgainstInterval([150, 170, 200], interval, "lower")).toMatchObject({ median: 170, comparison: "equal", denominator: 3 });
    expect(medianAgainstInterval([160], interval, "lower")).toMatchObject({ comparison: "equal" });
    expect(medianAgainstInterval([180], interval, "lower")).toMatchObject({ comparison: "equal" });
  });

  it("follows the direction of the metric (D1)", () => {
    expect(medianAgainstInterval([100, 120, 130], interval, "lower")).toMatchObject({ median: 120, comparison: "better" });
    expect(medianAgainstInterval([100, 120, 130], interval, "higher")).toMatchObject({ median: 120, comparison: "worse" });
    expect(medianAgainstInterval([0.9, 0.95, 1], { min: 0.8, max: 0.85 }, "higher")).toMatchObject({ median: 0.95, comparison: "better" });
    expect(medianAgainstInterval([190, 200], interval, "lower")).toMatchObject({ median: 195, comparison: "worse" });
  });

  it("takes the mean of the two middle values for an even count (D4)", () => {
    expect(medianAgainstInterval([100, 150, 190, 400], interval, "lower")).toMatchObject({ median: 170, comparison: "equal", denominator: 4 });
  });

  it("counts a run without the reading as the worst value, never leaves it out (D5)", () => {
    // Sans la règle, la médiane de [100, 110] serait meilleure.
    const lower = medianAgainstInterval([100, 110, undefined, undefined], interval, "lower");
    expect(lower).toMatchObject({ comparison: "worse", denominator: 4, notMeasured: 2 });
    const higher = medianAgainstInterval([0.99, undefined, undefined], { min: 0.8, max: 0.9 }, "higher");
    expect(higher).toMatchObject({ comparison: "worse", denominator: 3, notMeasured: 2 });
  });

  it("does not compare without an interval, and refuses an empty list", () => {
    expect(medianAgainstInterval([100], undefined, "lower")).toMatchObject({ comparison: "reference-not-evaluable" });
    expect(() => medianAgainstInterval([], interval, "lower")).toThrow("no complete run");
  });
});
