// Relevé des ressources du service `candidate` pendant une mesure (#100) :
// pic de mémoire, pic de CPU sur des fenêtres d'une seconde, mise à mort par
// la mémoire et freinage, pour chaque conteneur, puis pour la mesure.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { candidateUsage, containerUsage, cpuWindowPeak, parseCgroupSample } from "../../runner/candidate-usage.ts";

// Fichiers du cgroup relevés en CI par l'étalonnage (exécution 45509307133,
// relevé 1, étape `build`), copiés dans tests/fixtures/ci45509307133/.
const USAGE = "tests/fixtures/ci45509307133/oracle-artifacts/calibration-20261124T232316Z-aeb3037-ci45509307133.1-1/reading-1/usage/build";
const CPU_STAT = readFileSync(`${USAGE}/cpu.stat`, "utf8");
const MEMORY_PEAK = readFileSync(`${USAGE}/memory.peak`, "utf8");

describe("parseCgroupSample", () => {
  it("reads usage_usec, nr_throttled, throttled_usec and memory.peak from a real cgroup", () => {
    expect(parseCgroupSample({ cpuStat: CPU_STAT, memoryPeak: MEMORY_PEAK })).toEqual({
      usageUsec: 893616,
      throttledPeriods: 0,
      throttledUsec: 0,
      peakMemoryBytes: 136634368,
    });
  });

  it("leaves out what the cgroup did not give", () => {
    expect(parseCgroupSample({ cpuStat: "usage_usec 12\n", memoryPeak: undefined })).toEqual({ usageUsec: 12 });
    expect(parseCgroupSample({ cpuStat: undefined, memoryPeak: "max\n" })).toEqual({});
  });
});

describe("cpuWindowPeak", () => {
  it("is the highest number of cores used between two samples", () => {
    const samples = [
      { atMs: 0, usageUsec: 0 },
      { atMs: 1_000, usageUsec: 200_000 },
      { atMs: 2_000, usageUsec: 1_700_000 },
      { atMs: 3_000, usageUsec: 1_800_000 },
    ];

    expect(cpuWindowPeak(samples)).toBe(1.5);
  });

  it("ignores a window without elapsed time and a counter that went back (another container)", () => {
    expect(cpuWindowPeak([{ atMs: 0, usageUsec: 5 }, { atMs: 0, usageUsec: 900 }, { atMs: 1_000, usageUsec: 100 }])).toBeUndefined();
  });

  it("has no peak below two samples", () => {
    expect(cpuWindowPeak([{ atMs: 0, usageUsec: 0 }])).toBeUndefined();
  });
});

describe("containerUsage", () => {
  const samples = [
    { atMs: 0, sample: { usageUsec: 0, peakMemoryBytes: 10, throttledPeriods: 0, throttledUsec: 0 } },
    { atMs: 1_000, sample: { usageUsec: 500_000, peakMemoryBytes: 40, throttledPeriods: 1, throttledUsec: 30 } },
  ];

  it("keeps the last memory peak and throttling read, the CPU time and the peak of CPU", () => {
    expect(containerUsage({ container: "abc", samples, oomKilled: false })).toEqual({
      container: "abc",
      oomKilled: false,
      samples: 2,
      peakMemoryBytes: 40,
      cpuSeconds: 0.5,
      peakCpus: 0.5,
      throttledPeriods: 1,
      throttledUsec: 30,
    });
  });

  it("keeps the highest memory peak read, even when a later read is lower", () => {
    const later = [...samples, { atMs: 2_000, sample: { usageUsec: 600_000, peakMemoryBytes: 20 } }];

    expect(containerUsage({ container: "abc", samples: later, oomKilled: true })).toMatchObject({ oomKilled: true, peakMemoryBytes: 40, throttledPeriods: 1 });
  });

  it("records a container killed before any read, without values", () => {
    expect(containerUsage({ container: "abc", samples: [], oomKilled: true })).toEqual({ container: "abc", oomKilled: true, samples: 0 });
  });
});

describe("candidateUsage", () => {
  it("takes the highest peaks of all the containers, and says if one was killed by its memory limit", () => {
    const first = { container: "a", oomKilled: false, samples: 3, peakMemoryBytes: 50, cpuSeconds: 1, peakCpus: 0.4, throttledPeriods: 0, throttledUsec: 0 };
    const second = { container: "b", oomKilled: true, samples: 2, peakMemoryBytes: 90, cpuSeconds: 2, peakCpus: 0.2, throttledPeriods: 4, throttledUsec: 700 };

    expect(candidateUsage([first, second])).toEqual({
      containers: [first, second],
      peakMemoryBytes: 90,
      peakCpus: 0.4,
      oomKilled: true,
      throttledPeriods: 4,
      throttledUsec: 700,
    });
  });

  it("has no peak when no container could be read", () => {
    expect(candidateUsage([{ container: "a", oomKilled: false, samples: 0 }])).toEqual({ containers: [{ container: "a", oomKilled: false, samples: 0 }], oomKilled: false });
  });
});
