// Étalonnage réparti sur plusieurs jobs de CI (#89, spec de l'étape 3,
// « Relevés sur plusieurs machines ») : chaque job écrit une partie,
// l'assemblage les réunit en un résultat, ou refuse.
//
// Parties : découpées dans le vrai étalonnage versionné de l'exécution
// 46801879667 (results/calibration/, format 2, commit 5e25353) : ses cinq
// relevés, son environnement, sa machine et, pour les parties 1 à 3, un de ses
// trois relevés sous charge. Chaque variante ne change que ce que son test
// regarde.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type AssembledCalibration, assembleCalibration, assembleSingleMachine, CALIBRATION_PLAN, calibrationDefects, type CalibrationPart, underLoadReadingsOfPart } from "../../runner/calibration-assembly.ts";
import { LOCAL_CALIBRATION_DIR_FROM_ROOT } from "../../runner/paths.ts";
import { ROOT } from "../../shared/root.ts";
import { variant } from "../real-fixtures.ts";

const SOURCE = "results/calibration/20261202T032221Z-5e25353-ci46801879667.1-1.json";
const RECORD = JSON.parse(readFileSync(join(ROOT, SOURCE), "utf8"));
const RUN = { runId: "46801879667", attempt: 1, rank: 1 };

function part(number: number): CalibrationPart {
  const { machine, artifacts, images, imageContexts, runtimeImage, containerUser, ciRun: _ciRun, ...shared } = structuredClone(RECORD.environment);
  return {
    partFormat: 3,
    part: number,
    plan: { ...CALIBRATION_PLAN },
    calibratedAt: RECORD.calibratedAt,
    candidate: structuredClone(RECORD.candidate),
    // `buildPlatform` : ce format 2 d'avant #108 n'en porte pas.
    environment: { ...shared, buildPlatform: { os: "linux", arch: "amd64" }, machine, artifacts, images, imageContexts, runtimeImage, containerUser, ciRun: { ...RUN, rank: number } },
    multiples: structuredClone(RECORD.multiples),
    readings: structuredClone(RECORD.readings),
    underLoadReadings: number <= 3 ? [{ ...structuredClone(RECORD.underLoadReadings[number - 1]), reading: 1 }] : [],
  };
}

const parts = () => [1, 2, 3, 4, 5].map(part);
const assemble = (list: CalibrationPart[]) => assembleCalibration(list, RUN);
const changed = (number: number, change: (copy: CalibrationPart) => void) => parts().map((entry) => (entry.part === number ? variant(entry, change) : entry));

describe("the declared plan", () => {
  it("is 5 parts of 5 readings, and 3 readings under load on the first three", () => {
    expect(CALIBRATION_PLAN).toEqual({ parts: 5, readingsPerPart: 5, underLoadReadings: 3 });
    expect([1, 2, 3, 4, 5].map((number) => underLoadReadingsOfPart(CALIBRATION_PLAN, number))).toEqual([1, 1, 1, 0, 0]);
    expect(underLoadReadingsOfPart({ parts: 1, readingsPerPart: 5, underLoadReadings: 3 }, 1)).toBe(3);
  });
});

describe("assembleCalibration", () => {
  it("keeps every reading with its part, the machine of every part, and the limits of the real result they were cut from", () => {
    const result = assemble(parts());

    expect(result.format).toBe(3);
    expect(result.plan).toEqual(CALIBRATION_PLAN);
    expect(result.readings).toHaveLength(25);
    expect(result.readings.map(({ part, reading }) => `${part}.${reading}`).slice(4, 7)).toEqual(["1.5", "2.1", "2.2"]);
    expect(result.underLoadReadings.map(({ part }) => part)).toEqual([1, 2, 3]);
    expect(result.environment.machines).toEqual([1, 2, 3, 4, 5].map((number) => ({ part: number, ...RECORD.environment.machine })));
    expect(result.environment).not.toHaveProperty("machine");
    expect(result.environment.ciRun).toEqual(RUN);
    expect(result.parts.map(({ part, artifacts }) => [part, artifacts])).toEqual([1, 2, 3, 4, 5].map((number) => [number, RECORD.environment.artifacts]));
    expect(result.limits).toEqual(RECORD.limits);
    expect(calibrationDefects(result)).toEqual([]);
  });

  it("does not depend on the order of the parts, and dates the result from the first one that started", () => {
    const list = changed(4, (copy) => (copy.calibratedAt = "2026-12-02T03:00:00.000Z")).reverse();

    expect(assemble(list).calibratedAt).toBe("2026-12-02T03:00:00.000Z");
    expect(assemble(list).parts.map(({ part }) => part)).toEqual([1, 2, 3, 4, 5]);
  });

  // Cas 8 : la machine la plus lente fixe le délai, aucun relevé écarté.
  it("takes the maximum over all the machines: the slowest one sets the build timeout", () => {
    const slow = changed(5, (copy) => {
      copy.readings[2]!.build.durationMs = 10_110;
      copy.readings[2]!.values.buildDurationMs = 10_110;
    });

    const result = assemble(slow);

    expect(result.maximum.buildDurationMs).toBe(10_110);
    expect(result.limits.buildTimeoutMs).toBe(10_110 * 5);
  });

  // Cas 7 : la borne de CPU est le minimum des machines. Le vrai étalonnage,
  // sur 4 CPU, donne 2,57 ; une seule machine à 2 CPU ramène à 2.
  it("bounds the CPU limits by the smallest machine, for the build and for the start", () => {
    expect(assemble(parts()).limits.buildCpus).toBe(2.57);

    const { limits } = assemble(changed(3, (copy) => (copy.environment.machine = { ...copy.environment.machine, cpus: 2, docker: { ...copy.environment.machine.docker, cpus: 2 } })));

    // Pic sous charge faible : le démarrage reprend la limite de la construction.
    expect(limits).toMatchObject({ buildCpus: 2, startCpus: 2, startBound: { cpus: "build-limits" } });
  });

  it("says the smallest machine bounded the start, when the peak under load asks for more", () => {
    const busy = changed(1, (copy) => {
      copy.underLoadReadings[0]!.values.peakCpus = 1.9;
      (copy.underLoadReadings[0]!["candidateUsage"] as { peakCpus: number }).peakCpus = 1.9;
      copy.environment.machine = { ...copy.environment.machine, cpus: 2 };
    });

    expect(assemble(busy).limits).toMatchObject({ buildCpus: 2, startCpus: 2, startBound: { cpus: "machine-cpus" } });
  });

  it("takes the CPUs Docker sees when they are fewer than those of the host", () => {
    const { limits } = assemble(changed(2, (copy) => (copy.environment.machine = { ...copy.environment.machine, docker: { ...copy.environment.machine.docker, cpus: 2 } })));

    expect(limits.buildCpus).toBe(2);
  });

  // Cas 3.
  it.each([
    ["no part at all", () => [], "no calibration part"],
    ["a missing part", () => parts().slice(0, 4), "parts 5 missing"],
    ["the same part twice", () => [...parts(), part(2)], "part 2 appears 2 times"],
    ["a part with a reading missing", () => changed(2, (copy) => void copy.readings.pop()), "part 2 has 4 readings, 5 planned"],
    ["a part without its reading under load", () => changed(1, (copy) => (copy.underLoadReadings = [])), "part 1 has 0 readings under load, 1 planned"],
  ])("refuses %s", (_name, list, message) => {
    expect(() => assemble(list())).toThrow(message);
  });

  // Cas 4 : « Re-run failed jobs » mélangerait deux tentatives.
  it("refuses parts of two attempts of the run, and an assembly from another attempt or run than its parts", () => {
    const rerun = changed(4, (copy) => (copy.environment.ciRun = { ...RUN, attempt: 2, rank: 4 }));

    expect(() => assemble(rerun)).toThrow("part 4 is of CI run 46801879667 attempt 2, the assembly of 46801879667 attempt 1");
    expect(() => assembleCalibration(parts(), { ...RUN, attempt: 2 })).toThrow("part 1 is of CI run 46801879667 attempt 1");
    expect(() => assembleCalibration(parts(), { ...RUN, runId: "1" })).toThrow("the assembly of 1 attempt 1");
  });

  // Des artefacts de parties ne se réunissent pas à la main, hors du run.
  it("refuses CI parts assembled outside CI, and local parts assembled in CI", () => {
    expect(() => assembleCalibration(parts(), undefined)).toThrow("part 1 is of CI run 46801879667 attempt 1, the assembly of no CI run");
    expect(() => assemble(changed(1, (copy) => delete copy.environment.ciRun))).toThrow("part 1 is of no CI run");
  });

  // Cas 6.
  it.each<[string, (copy: CalibrationPart) => void, string]>([
    ["bench commit", (copy) => (copy.environment.benchCommit = "0".repeat(40)), "benchCommit"],
    ["inputs digest", (copy) => (copy.environment.calibrationInputs = { paths: [], files: {}, digest: "sha256:0000" }), "calibrationInputs"],
    ["calibration candidate", (copy) => (copy.candidate.contentDigest = "sha256:0000"), "candidate"],
    ["Node", (copy) => (copy.environment.node = "v22.0.0"), "node"],
    ["frozen date", (copy) => (copy.environment.frozenDate = "2000-01-01"), "frozenDate"],
    ["build platform", (copy) => (copy.environment.buildPlatform = { os: "linux", arch: "arm64" }), "buildPlatform"],
    ["Chromium", (copy) => (copy.environment.chromium = "1.0"), "chromium"],
    ["Playwright", (copy) => (copy.environment.playwright = "1.0"), "playwright"],
    ["browser image", (copy) => (copy.environment.browserImage = { reference: "x", image: "y", platform: "z" }), "browserImage"],
    ["multiples", (copy) => (copy.multiples = { timeouts: 6, resources: 2 }), "multiples"],
    ["safety cap", (copy) => (copy.environment.limits = {}), "limits"],
    ["plan", (copy) => (copy.plan = { ...CALIBRATION_PLAN, readingsPerPart: 4 }), "plan"],
  ])("refuses parts that differ on the %s", (_name, change, field) => {
    expect(() => assemble(changed(4, change))).toThrow(`part 4 differs from part 1 on ${field}`);
  });

  it("does not compare what each build on the spot changes: image digests, raw directory", () => {
    const rebuilt = changed(4, (copy) => {
      copy.environment.runtimeImage = "sha256:other";
      copy.environment.images = { legacy: "sha256:other" };
      copy.environment.artifacts = ".oracle-artifacts/other";
    });

    expect(assemble(rebuilt).parts[3]).toMatchObject({ runtimeImage: "sha256:other", artifacts: ".oracle-artifacts/other" });
  });

  // Revue de #89 : un nombre juste de relevés ne suffit pas, un relevé copié
  // à la place d'un autre est un relevé qui manque.
  it.each<[string, (copy: CalibrationPart) => void, string]>([
    ["a reading copied in place of another", (copy) => (copy.readings[4] = structuredClone(copy.readings[0]!)), "part 2 has readings 1, 2, 3, 4, 1, where 1 to 5 are planned"],
    ["a reading under load of another number", (copy) => (copy.underLoadReadings[0]!.reading = 2), "part 2 has readings under load 2, where 1 to 1 are planned"],
    ["values that are not those of the build and start", (copy) => (copy.readings[1]!.values.buildDurationMs = 1), "the values of reading 2.2"],
    ["a peak under load that its measure did not record", (copy) => (copy.underLoadReadings[0]!.values.peakCpus = 1.9), "the peaks of reading under load 2.1"],
    ["a field of the environment that the assembly does not know", (copy) => (copy.environment["added"] = 1), "part 2 differs from part 1 on environment.added"],
  ])("refuses %s", (_name, change, message) => {
    expect(() => assemble(changed(2, change))).toThrow(message);
  });

  // Revue de #89 : sans `--part`, l'étalonnage d'une seule machine se fait
  // aussi en CI, sans jamais être un résultat versionnable.
  it("assembles a single machine in CI, a result that the versioned check refuses", () => {
    const single = variant(part(1), (copy) => {
      copy.plan = { parts: 1, readingsPerPart: 5, underLoadReadings: 3 };
      copy.underLoadReadings = RECORD.underLoadReadings.map((reading: object) => structuredClone(reading));
    });

    const result = assembleSingleMachine(single);

    expect(result.limits).toEqual(RECORD.limits);
    expect(calibrationDefects(result).join("; ")).toContain("is not the declared plan");
  });

  it("refuses in CI a worktree that is not clean, and a plan that is not the declared one", () => {
    expect(() => assemble(parts().map((entry) => variant(entry, (copy) => (copy.environment.worktree = "dirty"))))).toThrow('the worktree is "dirty"');
    const short = parts().map((entry) => variant(entry, (copy) => (copy.plan = { ...CALIBRATION_PLAN, parts: 4 })));
    expect(() => assemble(short.slice(0, 4))).toThrow("is not the declared plan");
  });
});

// Cas 5 : ce que le contrôle des résultats versionnés refuse
// (tests/runner/versioned-calibrations.test.ts).
describe("calibrationDefects", () => {
  const result = () => assemble(parts());
  const defects = (change: (copy: AssembledCalibration) => void) => calibrationDefects(variant(result(), change)).join("; ");

  it("finds nothing to say of a result of an earlier format", () => {
    expect(calibrationDefects(RECORD)).toEqual([]);
  });

  // Revue de #89 : une partie seule, versionnée à la main, laisserait choisir
  // sa machine.
  it.each([
    ["a part alone", part(1)],
    ["a record without a format", {}],
    ["a record of an unknown format", { ...RECORD, format: 4 }],
  ])("refuses %s", (_name, record) => {
    expect(calibrationDefects(record)).toEqual([expect.stringContaining("not a calibration result")]);
  });

  it.each<[string, (copy: AssembledCalibration) => void, string]>([
    ["a reading removed", (copy) => void copy.readings.pop(), "part 5 has 4 readings, 5 planned"],
    ["a reading under load removed", (copy) => void copy.underLoadReadings.pop(), "part 3 has 0 readings under load, 1 planned"],
    ["a machine removed", (copy) => void copy.environment.machines.pop(), "machines"],
    ["a reading copied in place of another", (copy) => (copy.readings[24] = structuredClone(copy.readings[20]!)), "part 5 has readings 1, 2, 3, 4, 1"],
    ["a reading of a part outside the plan", (copy) => void copy.readings.push({ ...structuredClone(copy.readings[0]!), part: 9 }), "a reading is of part 9"],
    ["a peak under load edited", (copy) => (copy.underLoadReadings[0]!.values.peakMemoryBytes = 1), "the peaks of reading under load 1.1"],
    ["a part removed", (copy) => void copy.parts.pop(), "parts 5 missing"],
    ["a part of another attempt", (copy) => (copy.parts[1]!.ciRun = { ...RUN, attempt: 2, rank: 2 }), "part 2 is of CI run 46801879667 attempt 2"],
    ["a smaller plan in CI", (copy) => (copy.plan = { ...CALIBRATION_PLAN, parts: 4 }), "is not the declared plan"],
    ["limits edited", (copy) => (copy.limits.buildTimeoutMs += 1), "limits"],
    ["a maximum edited", (copy) => (copy.maximum.buildDurationMs = 1), "maximum"],
    ["a minimum edited", (copy) => (copy.minimum.buildDurationMs = 1), "minimum"],
    ["the maximum under load edited", (copy) => (copy.underLoad!.maximum.peakCpus = 9), "underLoad"],
    ["the values of a reading edited", (copy) => (copy.readings[3]!.values.buildDurationMs = 1), "values of reading 1.4"],
    ["multiples edited", (copy) => (copy.multiples = { timeouts: 1, resources: 2 }), "limits"],
  ])("says %s", (_name, change, message) => {
    expect(defects(change)).toContain(message);
  });
});

describe("migrabench calibrate --assemble", () => {
  const cli = (...args: string[]) => {
    const { GITHUB_ACTIONS: _ci, ...env } = process.env;
    return spawnSync(process.execPath, ["runner/cli.ts", "calibrate", ...args], { cwd: ROOT, env, encoding: "utf8" });
  };
  const directory = (list: CalibrationPart[]) => {
    const dir = mkdtempSync(join(tmpdir(), "mb-parts-"));
    for (const entry of list) writeFileSync(join(dir, `part${entry.part}.json`), JSON.stringify(entry));
    return dir;
  };
  const local = () => parts().map((entry) => variant(entry, (copy) => delete copy.environment.ciRun));

  it("writes one result from a directory of parts, outside CI under results/diagnostic/", () => {
    const run = cli("--assemble", directory(local()));

    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const file = /^Calibration: (.+)$/m.exec(run.stdout)![1]!;
    try {
      expect(file.startsWith(`${LOCAL_CALIBRATION_DIR_FROM_ROOT}/`)).toBe(true);
      expect(JSON.parse(readFileSync(join(ROOT, file), "utf8")).readings).toHaveLength(25);
    } finally {
      rmSync(join(ROOT, file), { force: true });
    }
  });

  it("refuses with exit code 4, naming why, when a part is missing", () => {
    const run = cli("--assemble", directory(local().slice(1)));

    expect(run.status).toBe(4);
    expect(run.stderr).toContain("refused-assembly: parts 1 missing");
    expect(run.stdout).toBe("");
  });

  it("refuses with exit code 4 a directory that no download created", () => {
    const run = cli("--assemble", join(tmpdir(), "mb-no-such-parts"));

    expect(run.status).toBe(4);
    expect(run.stderr).toContain("refused-assembly: no calibration part to assemble");
  });

  it.each([
    [["--part", "0"]],
    [["--part", "6"]],
    [["--part", "1", "--readings", "1"]],
    [["--part", "1", "--under-load-readings", "1"]],
    [["--part", "1", "--assemble", "x"]],
    [["--assemble", "x", "--readings", "1"]],
  ])("refuses %j as a usage error", (args) => {
    const run = cli(...args);

    expect(run.status).toBe(4);
    expect(run.stderr).toContain("refused-usage");
  });
});
