// Durées des jobs de mesures (#163) : lues sur une réponse réelle enregistrée
// de l'API (tests/fixtures/github-api/README.md), puis additionnées.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { durationsSummary, formatDuration, measureDurations, parseJobTimings, readEndedTimings, type JobTiming } from "../scripts/measure-durations.ts";

const recorded = JSON.parse(readFileSync(new URL("./fixtures/github-api/measures-jobs-run46015618324.json", import.meta.url), "utf8"));

function job(name: string, startedAt: string, completedAt: string, conclusion = "success"): JobTiming {
  return { name, conclusion, startedAt, completedAt };
}

describe("parseJobTimings", () => {
  it("reads the name, conclusion and times of each job of a real response", () => {
    expect(parseJobTimings(recorded)).toEqual([
      { name: "changes", conclusion: "success", startedAt: "2026-11-27T14:24:18Z", completedAt: "2026-11-27T14:24:25Z" },
      { name: "measures", conclusion: "success", startedAt: "2026-11-27T14:24:27Z", completedAt: "2026-11-27T15:04:14Z" },
    ]);
  });

  it("rejects a response without jobs", () => {
    expect(() => parseJobTimings({ message: "Not Found" })).toThrow(/jobs/);
  });
});

describe("formatDuration", () => {
  it.each([
    [2387, "39 min 47 s"],
    [60, "1 min 0 s"],
    [59, "59 s"],
  ])("formats %i s as %s", (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text);
  });
});

describe("measureDurations", () => {
  it("measures the single job of the real run: 39 min 47 s", () => {
    const durations = measureDurations(parseJobTimings(recorded), (name) => name === "measures");

    expect(durations.totalSeconds).toBe(2387);
    expect(durations.longest).toEqual({ name: "measures", seconds: 2387 });
  });

  it("adds the group jobs only, finds the longest, and the span from the first start to the last end", () => {
    const jobs = [
      job("changes", "2026-11-27T10:00:00Z", "2026-11-27T10:00:10Z"),
      job("measures / reference", "2026-11-27T10:00:20Z", "2026-11-27T10:05:20Z"),
      job("measures / role", "2026-11-27T10:00:30Z", "2026-11-27T10:14:30Z"),
      job("measures / xss", "2026-11-27T10:00:25Z", "2026-11-27T10:12:25Z", "failure"),
    ];

    const durations = measureDurations(jobs, (name) => name.startsWith("measures / "));

    expect(durations.jobs.map(({ name, seconds, conclusion }) => [name, seconds, conclusion])).toEqual([
      ["measures / reference", 300, "success"],
      ["measures / role", 840, "success"],
      ["measures / xss", 720, "failure"],
    ]);
    expect(durations.totalSeconds).toBe(1860);
    expect(durations.longest).toEqual({ name: "measures / role", seconds: 840 });
    expect(durations.spanSeconds).toBe(850);
    expect(durations.unsuccessful).toEqual(["measures / xss"]);
  });

  it("lists no unsuccessful job when every group succeeded", () => {
    expect(measureDurations(parseJobTimings(recorded), () => true).unsuccessful).toEqual([]);
  });

  it("refuses when no group job is found: a summary of nothing is no summary", () => {
    expect(() => measureDurations([job("changes", "2026-11-27T10:00:00Z", "2026-11-27T10:00:10Z")], (name) => name.startsWith("measures / "))).toThrow(/no measure job/);
  });

  it("refuses a group job that has not ended", () => {
    const running: JobTiming = { name: "measures / role", conclusion: null, startedAt: "2026-11-27T10:00:00Z", completedAt: null };

    expect(() => measureDurations([running], () => true)).toThrow(/measures \/ role/);
  });
});

describe("durationsSummary", () => {
  it("gives each job, the total and the longest job", () => {
    const summary = durationsSummary(
      measureDurations(
        [job("measures / reference", "2026-11-27T10:00:00Z", "2026-11-27T10:05:00Z"), job("measures / role", "2026-11-27T10:00:00Z", "2026-11-27T10:14:30Z")],
        () => true,
      ),
    );

    expect(summary).toContain("| measures / reference | 5 min 0 s | success |");
    expect(summary).toContain("Durée totale (somme des jobs) : 19 min 30 s");
    expect(summary).toContain("Plus long job : measures / role, 14 min 30 s");
    expect(summary).toContain("Du premier départ à la dernière fin : 14 min 30 s");
  });
});

// #293 : l'API a rendu, à l'exécution 48598397416, un job de mesures terminé
// sans heure de fin. La lecture se refait, bornée, avant d'échouer.
describe("readEndedTimings", () => {
  const real = JSON.parse(readFileSync(new URL("./fixtures/github-api/measures-groups-jobs-run48598397416.json", import.meta.url), "utf8"));
  // La réponse vue par le job `measures` : la même, `measures / auth` sans heure de fin.
  const authNotEnded = structuredClone(real);
  for (const job of authNotEnded.jobs) if (job.name === "measures / auth") job.completed_at = null;
  const isMeasureJob = (name: string) => name.startsWith("measures / ");

  function reader(...responses: unknown[]) {
    const reads: number[] = [];
    const waits: number[] = [];
    let index = 0;
    return {
      reads,
      waits,
      read: async () => {
        reads.push(index);
        return responses[Math.min(index++, responses.length - 1)];
      },
      wait: async (ms: number) => {
        waits.push(ms);
      },
    };
  }

  it("reads again a job that ended without an end time yet, then measures it", async () => {
    const api = reader(authNotEnded, real);
    const timings = await readEndedTimings(api.read, isMeasureJob, { wait: api.wait });
    expect(timings.find(({ name }) => name === "measures / auth")?.completedAt).toBe("2026-12-10T17:12:44Z");
    expect(api.reads).toHaveLength(2);
    expect(api.waits).toEqual([10_000]);
    expect(measureDurations(timings, isMeasureJob).unsuccessful).toEqual([]);
  });

  it("reads once when every measure job has its end time", async () => {
    const api = reader(real);
    await readEndedTimings(api.read, isMeasureJob, { wait: api.wait });
    expect(api.reads).toHaveLength(1);
    expect(api.waits).toEqual([]);
  });

  it("fails after six reads, ten seconds apart, naming the job", async () => {
    const api = reader(authNotEnded);
    await expect(readEndedTimings(api.read, isMeasureJob, { wait: api.wait })).rejects.toThrow("The measure job measures / auth has no end time after 6 reads of the API, 10 s apart");
    expect(api.reads).toHaveLength(6);
    expect(api.waits).toEqual([10_000, 10_000, 10_000, 10_000, 10_000]);
  });

  // Relecture de Gemini de 3bd0b69, à corriger 5.
  it("reads again a job that has its end time but no conclusion yet", async () => {
    const noConclusion = structuredClone(real);
    for (const job of noConclusion.jobs) if (job.name === "measures / auth") job.conclusion = null;
    const api = reader(noConclusion, real);
    const timings = await readEndedTimings(api.read, isMeasureJob, { wait: api.wait });
    expect(api.reads).toHaveLength(2);
    expect(measureDurations(timings, isMeasureJob).unsuccessful).toEqual([]);
    await expect(readEndedTimings(reader(noConclusion).read, isMeasureJob, { wait: async () => {} })).rejects.toThrow("The measure job measures / auth has no conclusion after 6 reads of the API, 10 s apart");
  });

  it("takes an absent completed_at for a missing end time: read again, then fail", async () => {
    const absent = structuredClone(real);
    for (const job of absent.jobs) if (job.name === "measures / auth") delete job.completed_at;
    const api = reader(absent, real);
    expect((await readEndedTimings(api.read, isMeasureJob, { wait: api.wait })).find(({ name }) => name === "measures / auth")?.completedAt).toBe("2026-12-10T17:12:44Z");
    expect(api.reads).toHaveLength(2);
    const stuck = reader(absent);
    await expect(readEndedTimings(stuck.read, isMeasureJob, { wait: stuck.wait })).rejects.toThrow("The measure job measures / auth has no end time after 6 reads of the API, 10 s apart");
    expect(stuck.reads).toHaveLength(6);
  });

  it("never measures NaN from an absent completed_at", () => {
    const absent = structuredClone(real);
    for (const job of absent.jobs) if (job.name === "measures / auth") delete job.completed_at;
    expect(() => measureDurations(parseJobTimings(absent), isMeasureJob)).toThrow("The measure job measures / auth has not ended");
    const notString = { name: "measures / auth", conclusion: "success", startedAt: "2026-12-10T16:53:59Z", completedAt: undefined } as unknown as JobTiming;
    expect(() => measureDurations([notString], isMeasureJob)).toThrow("The measure job measures / auth has not ended");
  });
});
