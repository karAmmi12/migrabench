// Toutes les exécutions d'étalonnage d'une campagne (#249, revue de
// conception validée par Karim le 04/12) : la liste, la suite des numéros et
// la tentative retenue, sur de vraies réponses de l'API
// (calibration-run-fixtures.ts).
import { describe, expect, it } from "vitest";
import { cited, sha256 } from "../../shared/digest.ts";
import { type CalibrationFacts, type CalibrationRunsDeclaration, type CalibrationSnapshot, calibrationAttempts, checkCalibrationRuns, proposedAttempts } from "../../score/calibration-runs.ts";
import { asMainDispatch, FROZEN_AT, realSnapshot, RESULT_FILE, RESULT_TEXT, runNumbered } from "./calibration-run-fixtures.ts";

const record = JSON.parse(RESULT_TEXT) as { environment: { calibrationInputs: { digest: string } } };
// Faits Git donnés en entrée : le commit de la campagne a les entrées
// d'étalonnage de tous les commits, sauf ceux nommés.
function facts({ otherInputs = [] as string[], notDescending = [] as string[], changing = [] as string[], offMainLine = [] as string[] } = {}): CalibrationFacts {
  return {
    frozenAt: FROZEN_AT,
    sameInputs: (commit) => !otherInputs.some((prefix) => commit.startsWith(prefix)),
    descendsFrom: (commit) => !notDescending.some((prefix) => commit.startsWith(prefix)),
    changesInputs: (commit) => changing.includes(commit),
    onMainLine: (commit) => !offMainLine.includes(commit),
  };
}

const matrix = () => asMainDispatch(realSnapshot(), 169);

function check(snapshot: CalibrationSnapshot, change: (declared: CalibrationRunsDeclaration) => void = () => {}, given: CalibrationFacts = facts(), fixes: string[] = [], admitted: string[] = fixes) {
  const text = JSON.stringify(snapshot);
  const declared: CalibrationRunsDeclaration = { snapshot: { file: "results/campaigns/x.calibration-runs.json", digest: cited(sha256(text)) }, attempts: [] };
  declared.attempts = proposedAttempts(snapshot, given, [], fixes, "an earlier or ineligible attempt");
  change(declared);
  return checkCalibrationRuns({
    declared,
    snapshot: { path: declared.snapshot.file, text },
    calibration: { file: RESULT_FILE, digest: cited(sha256(RESULT_TEXT)), text: RESULT_TEXT },
    inputsDigest: record.environment.calibrationInputs.digest,
    fixes,
    admittedFixes: admitted,
    facts: given,
  });
}

describe("the calibration attempts of a snapshot", () => {
  it("lists every attempt since the freeze with a calibration job that is not skipped (A1, A3)", () => {
    expect(calibrationAttempts(realSnapshot(), FROZEN_AT).map(({ runNumber, attempt }) => [runNumber, attempt])).toEqual([[166, 1], [169, 1]]);
  });

  it("lists each attempt of a rerun, whatever its outcome (B1, B3)", () => {
    const snapshot = realSnapshot();
    const run = runNumbered(snapshot, 169);
    run.run_attempt = 2;
    run.attempts.push({ ...run.attempts[0]!, run_attempt: 2, conclusion: "cancelled", run_started_at: "2026-12-04T02:00:00Z" });

    expect(calibrationAttempts(snapshot, FROZEN_AT).map(({ runNumber, attempt, conclusion }) => [runNumber, attempt, conclusion])).toContainEqual([169, 2, "cancelled"]);
  });

  it("lists a rerun made after the freeze of a run older than the anchor", () => {
    const snapshot = realSnapshot();
    const old = structuredClone(runNumbered(snapshot, 166));
    Object.assign(old, { id: 1, run_number: 100, created_at: "2026-12-01T00:00:00Z", run_attempt: 2 });
    old.attempts = [{ ...old.attempts[0]!, run_started_at: "2026-12-01T00:00:00Z" }, { ...old.attempts[0]!, run_attempt: 2, run_started_at: "2026-12-03T20:00:00Z" }];
    snapshot.runs.unshift(old);

    expect(calibrationAttempts(snapshot, FROZEN_AT).map(({ runNumber, attempt }) => `${runNumber}.${attempt}`)).toEqual(["100.2", "166.1", "169.1"]);
  });

  it.each([
    ["a gap in the run numbers (C1)", (s: CalibrationSnapshot) => void s.runs.splice(3, 1), "run numbers 168"],
    ["no anchor created before the freeze (A2)", (s: CalibrationSnapshot) => void s.runs.shift(), "created before the criteria freeze"],
    ["a run still in progress (A4)", (s: CalibrationSnapshot) => void (runNumbered(s, 170).status = "in_progress"), "is in_progress"],
    ["a missing attempt (B1)", (s: CalibrationSnapshot) => void (runNumbered(s, 170).run_attempt = 2), "attempts 1"],
    ["a run of another workflow", (s: CalibrationSnapshot) => void (runNumbered(s, 170).path = ".github/workflows/other.yml"), "other.yml"],
    ["a run listed twice", (s: CalibrationSnapshot) => void s.runs.push(runNumbered(s, 170)), "twice"],
  ])("refuses %s", (_label, change, message) => {
    const snapshot = realSnapshot();
    change(snapshot);

    expect(() => calibrationAttempts(snapshot, FROZEN_AT)).toThrow(message);
  });
});

describe("the retained attempt (D1)", () => {
  it("is the successful workflow_dispatch attempt on main", () => {
    const checked = check(matrix());

    expect(checked.retained).toMatchObject({ runId: "47228518130", attempt: 1 });
    expect(checked.attempts.map(({ status }) => status)).toEqual(["abandoned", "retained"]);
    expect(checked.unsuccessful).toBe(0);
  });

  it("is the first of two successful ones: retaining the later one is refused", () => {
    const snapshot = asMainDispatch(realSnapshot(), 166, 169);

    const later = (declared: CalibrationRunsDeclaration) => {
      Object.assign(declared.attempts[0]!, { status: "abandoned", reason: "slow machines" });
      declared.attempts[1]!.status = "retained";
    };

    expect(() => check(snapshot, later)).toThrow("the first successful attempt on main is run 47165507838");
  });

  it.each([
    ["on a pull request", realSnapshot(), facts()],
    ["with other calibration inputs", matrix(), facts({ otherInputs: ["083410e"] })],
  ])("is none for an attempt %s", (_label, snapshot, given) => {
    expect(() => check(snapshot, undefined, given)).toThrow("no successful workflow_dispatch attempt on main");
  });

  it("must descend from every fix of an abandoned phase D (D2)", () => {
    const snapshot = asMainDispatch(realSnapshot(), 166, 169);
    const given = facts({ notDescending: ["e3eef1e"] });

    expect(check(snapshot, undefined, given, ["f".repeat(40)]).retained.runId).toBe("47228518130");
  });

  // Revue spec de #249 : sans ce contrôle, déclarer comme correction un
  // commit quelconque, postérieur à un étalonnage défavorable, l'écarte.
  it("refuses as a fix a commit that is neither an admitted fix nor a change of the calibration inputs", () => {
    const snapshot = asMainDispatch(realSnapshot(), 166, 169);
    const later = "a".repeat(40);

    expect(() => check(snapshot, undefined, facts({ notDescending: ["e3eef1e"] }), [later], [])).toThrow(`${later}, given as the fix of abandoned measures, is not a correction of the bench`);
    expect(check(snapshot, undefined, facts({ notDescending: ["e3eef1e"], changing: [later] }), [later], []).retained.runId).toBe("47228518130");
  });

  // Relecture ciblée de #249 : un commit de fusion de `main` vers une branche
  // « change » les entrées face à son premier parent.
  it("refuses as a fix a commit off the first-parent line of the campaign's commit", () => {
    const merge = "a".repeat(40);

    expect(() => check(matrix(), undefined, facts({ changing: [merge], offMainLine: [merge] }), [merge])).toThrow("is not a correction of the bench");
  });

  it("skips a first attempt that failed, still listed and counted (D4)", () => {
    const snapshot = asMainDispatch(realSnapshot(), 166, 169);
    const failed = runNumbered(snapshot, 166).attempts[0]!;
    failed.conclusion = "cancelled";
    failed.jobs = failed.jobs.map((job) => (job.name === "calibration" ? { ...job, conclusion: "cancelled" } : job));
    const checked = check(snapshot);

    expect(checked.retained.runId).toBe("47228518130");
    expect(checked.unsuccessful).toBe(1);
  });
});

describe("the declaration of a campaign file (E1)", () => {
  it.each([
    ["leaves out an attempt", (d: CalibrationRunsDeclaration) => void d.attempts.shift(), "leaves out run 47165507838 attempt 1"],
    ["adds an attempt the snapshot does not have", (d: CalibrationRunsDeclaration) => void d.attempts.push({ ...d.attempts[0]!, runId: "9" }), "lists run 9 attempt 1"],
    ["lists an attempt twice", (d: CalibrationRunsDeclaration) => void d.attempts.push(d.attempts[0]!), "twice"],
    ["changes a conclusion", (d: CalibrationRunsDeclaration) => void (d.attempts[0]!.conclusion = "failure"), "conclusion"],
    ["abandons without reason", (d: CalibrationRunsDeclaration) => void delete d.attempts[0]!.reason, "without a reason"],
    ["retains none", (d: CalibrationRunsDeclaration) => void Object.assign(d.attempts[1]!, { status: "abandoned", reason: "slow" }), "the first successful attempt"],
    ["retains two", (d: CalibrationRunsDeclaration) => void (d.attempts[0]!.status = "retained"), "the first successful attempt"],
    ["cites another snapshot digest", (d: CalibrationRunsDeclaration) => void (d.snapshot.digest = "sha256:0000"), "digest"],
  ])("is refused when it %s", (_label, change, message) => {
    expect(() => check(matrix(), change)).toThrow(message);
  });

  it("is refused with an abandoned attempt whose proposed reason was left empty", () => {
    expect(() => check(matrix(), (d) => void (d.attempts[0]!.reason = ""))).toThrow("without a reason");
  });

  it("is refused when the cited calibration result is not the retained attempt", () => {
    const snapshot = asMainDispatch(realSnapshot(), 166);

    expect(() => check(snapshot)).toThrow("the cited calibration comes from run 47228518130");
  });
});
