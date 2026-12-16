// Mémoire pendant un run cadré (#330, demande de Karim du 16/12 ; spec 07,
// modification du 16/12) : la marge de la VM est d'environ 4 %. Les arrêts
// pour mémoire de la VM (`oom_kill` de /proc/vmstat) et de chaque conteneur,
// et la pression mémoire (/proc/pressure/memory), sont relevés dans la
// provenance. Un OOM, ou un relevé impossible, arrête la campagne jusqu'à une
// décision de Karim. Formats relevés le 16/12 dans la VM de Docker Desktop,
// depuis un conteneur :
//   oom_kill 0
//   some avg10=0.00 avg60=0.00 avg300=0.00 total=4391
//   full avg10=0.00 avg60=0.00 avg300=0.00 total=3328
import { describe, expect, it } from "vitest";
import { campaignStopProblems, memoryEvents, parseVmMemory } from "../../../runner/agent-run/memory-events.ts";

const READ_16_12 = "oom_kill 0\nsome avg10=0.00 avg60=0.00 avg300=0.00 total=4391\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=3328\n";
const at = (oomKills: number, someAvg10: number, someTotal: number, fullAvg10 = 0, fullTotal = 0) =>
  `oom_kill ${oomKills}\nsome avg10=${someAvg10.toFixed(2)} avg60=0.00 avg300=0.00 total=${someTotal}\nfull avg10=${fullAvg10.toFixed(2)} avg60=0.00 avg300=0.00 total=${fullTotal}\n`;

describe("reading the memory of the VM", () => {
  it("reads the OOM kills and the pressure, as read on 16/12", () => {
    expect(parseVmMemory(READ_16_12)).toEqual({ oomKills: 0, some: { avg10: 0, total: 4391 }, full: { avg10: 0, total: 3328 } });
  });

  it("reads nothing from a partial or foreign output", () => {
    expect(parseVmMemory("oom_kill 0\n")).toBeUndefined();
    expect(parseVmMemory("some avg10=0.00 avg60=0.00 avg300=0.00 total=1\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=1\n")).toBeUndefined();
    expect(parseVmMemory("cat: /proc/pressure/memory: No such file or directory\n")).toBeUndefined();
  });
});

describe("the memory events of a framed run", () => {
  it("says no OOM, with the pressure of the run, when nothing was killed", () => {
    const events = memoryEvents({ start: at(2, 0, 100), samples: [at(2, 3.5, 500, 1.25, 50)], end: at(2, 0.5, 900, 0, 80), containerOoms: [] });
    expect(events).toEqual({ status: "measured", oom: false, vmOomKills: 0, containerOoms: [], pressure: { someAvg10Max: 3.5, fullAvg10Max: 1.25, someStallUs: 800, fullStallUs: 80 } });
  });

  it("says OOM when the VM killed a process during the run (witness)", () => {
    expect(memoryEvents({ start: at(2, 0, 0), samples: [], end: at(3, 0, 0), containerOoms: [] })).toMatchObject({ status: "measured", oom: true, vmOomKills: 1 });
  });

  it("says OOM when a container was killed by its limit (witness)", () => {
    expect(memoryEvents({ start: at(0, 0, 0), samples: [], end: at(0, 0, 0), containerOoms: ["x-application"] })).toMatchObject({ status: "measured", oom: true, containerOoms: ["x-application"] });
  });

  it("is unmeasured when a container of the run cannot be read, never without OOM (relecture Gemini de #330)", () => {
    expect(memoryEvents({ start: at(0, 0, 0), samples: [], end: at(0, 0, 0), containerOoms: [], unread: ["x-application"] })).toEqual({ status: "unmeasured", reason: "the state of x-application cannot be read", containerOoms: [] });
  });

  it("is unmeasured when a counter of the VM goes backwards (witness)", () => {
    expect(memoryEvents({ start: at(3, 0, 100), samples: [], end: at(2, 0, 200), containerOoms: [] })).toMatchObject({ status: "unmeasured", reason: "a counter of the VM went backwards: oom_kill 3 then 2" });
    expect(memoryEvents({ start: at(0, 0, 500), samples: [], end: at(0, 0, 200), containerOoms: [] })).toMatchObject({ status: "unmeasured", reason: "a counter of the VM went backwards: some total 500 then 200" });
  });

  it("is unmeasured when the VM cannot be read, never without OOM", () => {
    expect(memoryEvents({ start: undefined, samples: [], end: at(0, 0, 0), containerOoms: [] })).toEqual({ status: "unmeasured", reason: "the memory of the VM was not read before the agent", containerOoms: [] });
    expect(memoryEvents({ start: at(0, 0, 0), samples: [], end: undefined, containerOoms: ["x-archivage"] })).toEqual({ status: "unmeasured", reason: "the memory of the VM was not read after the agent", containerOoms: ["x-archivage"] });
  });
});

describe("the stop of the campaign", () => {
  const measured = { status: "measured", oom: false, vmOomKills: 0, containerOoms: [], pressure: { someAvg10Max: 0, fullAvg10Max: 0, someStallUs: 0, fullStallUs: 0 } };
  const run = (path: string, memory: unknown) => ({ path, record: { providedStack: { lost: false, memory } } });

  it("lets the campaign go on after framed runs without OOM, and ignores runs without the provided stack", () => {
    expect(campaignStopProblems([run("a/run-01", measured), { path: "b/run-01", record: {} }], [])).toEqual([]);
  });

  it("stops it after an OOM, or a reading that is missing or unmeasured (witness)", () => {
    const problems = campaignStopProblems([run("a/run-01", { ...measured, oom: true, vmOomKills: 1 }), run("a/run-02", { status: "unmeasured", reason: "x", containerOoms: [] }), run("a/run-03", undefined)], []);
    expect(problems).toEqual([
      "a/run-01: out of memory during a framed run (VM 1, containers none): the campaign stops until Karim decides, recorded in results/framing/memory-decisions.json",
      "a/run-02: the memory of a framed run was not measured (x): the campaign stops until Karim decides, recorded in results/framing/memory-decisions.json",
      "a/run-03: the memory of a framed run was not measured (no reading): the campaign stops until Karim decides, recorded in results/framing/memory-decisions.json",
    ]);
  });

  it.each([
    ["a status of its own", { status: "fine" }],
    ["a measured reading without oom", { ...measured, oom: undefined }],
    ["a measured reading with a negative count", { ...measured, vmOomKills: -1 }],
    ["a measured reading without pressure", { ...measured, pressure: undefined }],
    ["an unmeasured reading without reason", { status: "unmeasured", containerOoms: [] }],
    ["a list of containers that is not a list of names", { ...measured, containerOoms: [1] }],
  ])("stops it after a malformed reading: %s (witness, relecture Gemini de #330)", (_, memory) => {
    expect(campaignStopProblems([run("a/run-01", memory)], [])).toEqual(["a/run-01: the memory reading of a framed run is malformed: the campaign stops until Karim decides, recorded in results/framing/memory-decisions.json"]);
  });

  it("goes on once Karim's decision on that run is recorded", () => {
    expect(campaignStopProblems([run("a/run-01", { ...measured, oom: true })], ["a/run-01"])).toEqual([]);
  });
});
