// `migrabench agent-run`, de bout en bout sur un hôte factice (spec de
// l'étape 6, « `migrabench agent-run` », étapes 0 à 9 ; revue de conception
// de #234, validée par Karim le 04/12). Les témoins de l'issue et les
// contournements validés par la revue sont des candidats de test.
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { agentRun, recoverRun } from "../../../runner/agent-run/run.ts";
import type { AgentRunRecord, ConfigurationFile, InterruptionRecord } from "../../../score/configuration.ts";
import { substitutedJournal, TRIAL_JOURNAL } from "../../score/agent-records.ts";
import { RELAY_LOG, substitutedRelay } from "../../score/relay-fixtures.ts";
import { ACCOUNT, configuration, DIRECTORY, type FakeHost, fakeHost, type FakeOptions, ID, kitCampaignText, readJson, TOKEN, VM_OF_04_12 } from "./fake-host.ts";

function mkdirSafe(root: string, path: string): string {
  mkdirSync(join(root, path), { recursive: true });
  return join(root, path);
}

const hosts: FakeHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});
function host(options: FakeOptions = {}): FakeHost {
  const made = fakeHost(options);
  hosts.push(made);
  return made;
}
const CONTROL = { mode: "control" as const, configuration: `results/configurations/${ID}.json`, kit: "fixtures/dev-kit" };
const COUNTED = { mode: "counted" as const, configuration: ID, run: "run-01" };
const touchesTheStack = (calls: readonly string[]) => calls.filter((call) => /^(lock|stack|docker (run|probe))/.test(call));
const files = (root: string, dir: string): string[] =>
  existsSync(join(root, dir))
    ? readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1))
        .toSorted()
    : [];

describe("the refusals before the stack (steps 0 and 1)", () => {
  it("refuses a missing prerequisite before any action on the stack (witness of the issue)", async () => {
    const h = host({ env: {} });
    const result = await agentRun(h, COUNTED);
    expect(result).toMatchObject({ status: "refused" });
    expect(touchesTheStack(h.calls)).toEqual([]);
  });

  it("refuses a kit whose digest differs from the declaration, before the stack (witness of the issue)", async () => {
    const h = host();
    writeFileSync(join(h.root, "fixtures/dev-kit/brief.md"), "# Brief changé\n");
    const result = await agentRun(h, CONTROL);
    expect(result).toMatchObject({ status: "refused", problems: [expect.stringMatching(/^brief: the kit gives sha256:/)] });
    expect(touchesTheStack(h.calls)).toEqual([]);
  });

  it("refuses a configuration whose declared copy differs from the copy of the legacy", async () => {
    const h = host();
    writeFileSync(join(h.root, `results/configurations/${ID}.json`), JSON.stringify(configuration({ kit: { ...configuration().kit, copyDigest: `sha256:${"0".repeat(64)}` } })));
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: [expect.stringMatching(/^copyDigest:/)] });
  });

  it("refuses a counted run from a branch, a name already used, and a run beyond N (A2, B1, B3)", async () => {
    expect(await agentRun(host({ head: "a", originMain: "b" }), COUNTED)).toMatchObject({ status: "refused", problems: ["HEAD a is not origin/main b: a counted run starts from origin/main"] });
    expect(await agentRun(host({ usedRunNames: { names: ["run-01"], open: 0 } }), COUNTED)).toMatchObject({ status: "refused", problems: ["Run run-01 is not the next free name of the configuration: run-02"] });
    expect(await agentRun(host({ usedRunNames: { names: ["run-01", "run-02", "run-03"], open: 3 } }), { ...COUNTED, run: "run-04" })).toMatchObject({ status: "refused", problems: ["Configuration claude-code-without-framing has 3 runs in N already, N is 3"] });
  });

  it("refuses a counted run on a Docker VM of another size before the stack: no record, no relaunch used, both versions named (C1 of #250)", async () => {
    const h = host({ vm: { memoryBytes: 8212692992, desktop: "Docker Desktop 4.56.0 (215000)" } });
    expect(await agentRun(h, COUNTED)).toMatchObject({
      status: "refused",
      problems: [
        "The Docker VM has 8212692992 bytes of memory, where the kit fixes 8216887296: Docker Desktop 4.56.0 (215000) runs, where the kit was fixed with Docker Desktop 4.55.0 (213807); an update of Docker Desktop changes the memory its VM sees, install Docker Desktop 4.55.0 (213807) again, then launch again; nothing is recorded",
      ],
    });
    expect(touchesTheStack(h.calls)).toEqual([]);
    expect(h.calls.filter((call) => call.startsWith("git"))).toEqual([]);
    expect(h.state.read()).toBeUndefined();
  });

  it("does not hold a control run to the VM of the kit: it has none", async () => {
    expect(await agentRun(host({ vm: { memoryBytes: 8212692992, desktop: "Docker Desktop 4.56.0 (215000)" } }), CONTROL)).toMatchObject({ status: "done" });
  });

  it("counts in N a bench failure of the budget after an interruption, never a failure before the agent (#250)", async () => {
    const stops = { "run-01": { cause: "interrupted", signal: "SIGINT" }, "run-02": { cause: "bench", bench: { reason: "access-mismatch" } }, "run-03": { cause: "bench", bench: { reason: "session-not-started" } } };
    const h = host({ usedRunNames: { names: Object.keys(stops), open: 0 } });
    for (const [name, record] of Object.entries(stops)) writeFileSync(join(mkdirSafe(h.root, `results/interruptions/${ID}/${name}`), "interruption.json"), JSON.stringify(record));
    writeFileSync(join(h.root, `results/configurations/${ID}.json`), JSON.stringify(configuration({ runs: [`${DIRECTORY}/run-04`], interruptions: Object.keys(stops).map((name) => `results/interruptions/${ID}/${name}`) })));
    mkdirSafe(h.root, `${DIRECTORY}/run-04`);
    // 1 run + 1 arrêt compté (le second du budget) : 2 dans N.
    writeFileSync(join(h.root, "prompts/as-is/campaign.json"), kitCampaignText(2));
    expect(await agentRun(h, { ...COUNTED, run: "run-05" })).toMatchObject({ status: "refused", problems: ["Configuration claude-code-without-framing has 2 runs in N already, N is 2"] });
  });

  it("leaves out of the budget a stop whose partial journal shows a substitution, as the score does (review of #250)", async () => {
    const h = host({ usedRunNames: { names: ["run-01", "run-02", "run-03"], open: 0 } });
    const records: Record<string, { record: object; journal?: string }> = {
      "run-01": { record: { cause: "interrupted", signal: "SIGINT", journal: { file: "session.jsonl", digest: "x" } }, journal: substitutedJournal() },
      "run-02": { record: { cause: "interrupted", signal: "SIGINT" } },
    };
    for (const [name, { record, journal }] of Object.entries(records)) {
      const dir = mkdirSafe(h.root, `results/interruptions/${ID}/${name}`);
      writeFileSync(join(dir, "interruption.json"), JSON.stringify(record));
      if (journal !== undefined) writeFileSync(join(dir, "session.jsonl"), journal);
      writeFileSync(join(dir, "gateway.jsonl"), journal === undefined ? RELAY_LOG : substitutedRelay());
    }
    writeFileSync(join(h.root, `results/configurations/${ID}.json`), JSON.stringify(configuration({ runs: [`${DIRECTORY}/run-03`], interruptions: Object.keys(records).map((name) => `results/interruptions/${ID}/${name}`) })));
    mkdirSafe(h.root, `${DIRECTORY}/run-03`);
    // Score : 1 run, run-01 substitué hors budget, run-02 relancé : 1 dans N.
    writeFileSync(join(h.root, "prompts/as-is/campaign.json"), kitCampaignText(2));
    expect(await agentRun(h, { ...COUNTED, run: "run-04" })).toMatchObject({ status: "done" });
  });

  it("refuses, without touching the stack, when Docker gives no VM", async () => {
    const h = host();
    h.docker.vm = async () => {
      throw new Error("Docker did not answer within 120000 ms, the bench killed the command: docker info");
    };
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: ["Docker gives no VM: Docker did not answer within 120000 ms, the bench killed the command: docker info"] });
    expect(touchesTheStack(h.calls)).toEqual([]);
  });

  it("refuses while a run of the configuration was closed without merge: a run is never set aside (B2)", async () => {
    expect(await agentRun(host({ usedRunNames: { names: ["run-01"], open: 0, closedUnmerged: ["run-01"] } }), { ...COUNTED, run: "run-02" })).toMatchObject({
      status: "refused",
      problems: ["The pull request of run-01 was closed without merge: version its outcome before any other run"],
    });
  });

  it("refuses while a previous launch has no record, until it is recovered (D3)", async () => {
    const h = host({ state: { configuration: ID, run: "run-01", mode: "counted", phase: "agent", container: "agent-run-x", workDir: "/tmp/x", journalPath: "/tmp/none.jsonl", startedAt: "2026-12-10T07:00:00.000Z", runDir: `${DIRECTORY}/run-01`, recordDir: `results/interruptions/${ID}/run-01`, configurationPath: `results/configurations/${ID}.json`, kit: configuration().kit, toolVersion: "2.1.332 (Claude Code)", benchCommit: "c0ffee", image: "migrabench-agent-claude-code" } });
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringContaining("--recover")] });
  });
});

describe("a complete run", () => {
  it("redacts both addresses of a campaign on two accounts, in the journal and in the delivery", async () => {
    const second = "second.account@example.invalid";
    const h = host({ env: { CLAUDE_CODE_OAUTH_TOKEN: TOKEN, MIGRABENCH_CAMPAIGN_ACCOUNT: `${ACCOUNT},${second}` }, agent: { files: { "nouvelle-application/package.json": "{}\n", "nouvelle-application/notes.md": `${second} ${ACCOUNT}\n` }, journal: `${TRIAL_JOURNAL.trimEnd()}\n{"type":"note","accounts":"${ACCOUNT} ${second}"}\n` } });
    const result = await agentRun(h, CONTROL);
    expect(result).toMatchObject({ status: "done", outcome: { kind: "run" } });
    const runDir = (result as { runDir: string }).runDir;
    expect(readFileSync(join(h.root, runDir, "candidate/notes.md"), "utf8")).toBe("<CAMPAIGN_ACCOUNT> <CAMPAIGN_ACCOUNT>\n");
    expect(readFileSync(join(h.root, runDir, "provenance/session.jsonl"), "utf8")).toContain('"accounts":"<CAMPAIGN_ACCOUNT> <CAMPAIGN_ACCOUNT>"');
    expect(readJson<{ journal: { redactions: Record<string, number> } }>(h, `${runDir}/provenance/agent-run.json`).journal.redactions["<CAMPAIGN_ACCOUNT>"]).toBe(2);
  });

  it("versions the delivery and its provenance, the journal redacted, then restarts the stack and releases the lock", async () => {
    const h = host({ agent: { files: { "nouvelle-application/package.json": "{}\n", "nouvelle-application/.env": `TOKEN=${TOKEN}\n` }, journal: `${TRIAL_JOURNAL.trimEnd()}\n{"type":"note","home":"/Users/someone","account":"${ACCOUNT}"}\n` } });
    const result = await agentRun(h, CONTROL);
    expect(result).toMatchObject({ status: "done", outcome: { kind: "run" } });
    const runDir = (result as { runDir: string }).runDir;
    expect(runDir).toMatch(/^fixtures\/control-runs\/claude-code-without-framing\/\d{8}T\d{6}Z$/);
    expect(files(h.root, runDir)).toEqual([`${runDir}/candidate/.env`, `${runDir}/candidate/package.json`, `${runDir}/provenance/agent-run.json`, `${runDir}/provenance/gateway.jsonl`, `${runDir}/provenance/isolation.txt`, `${runDir}/provenance/session.jsonl`]);
    const journal = readFileSync(join(h.root, runDir, "provenance/session.jsonl"), "utf8");
    expect(journal).not.toContain("/Users/someone");
    expect(journal).not.toContain(ACCOUNT);
    expect(readFileSync(join(h.root, runDir, "candidate/.env"), "utf8")).toBe("TOKEN=<OAUTH_TOKEN>\n");
    const record = readJson<AgentRunRecord & Record<string, unknown>>(h, `${runDir}/provenance/agent-run.json`);
    expect(record).toMatchObject({ format: "agent-run/1", configuration: ID, kit: configuration().kit, stoppedAtCeiling: false, mode: "control", toolVersion: "2.1.332 (Claude Code)", delivery: { delivered: true, removed: [], redactions: [{ file: ".env", label: "<OAUTH_TOKEN>", count: 1 }] } });
    expect(Object.keys(record)).toEqual(expect.arrayContaining(["machineLoad", "durationMs", "ceilingMs", "container", "journal", "benchCommit", "image"]));
    expect(JSON.stringify(record)).not.toContain(TOKEN);
    expect(h.calls.at(-4)).toMatch(/^git commit /);
    expect(h.calls.slice(-2)).toEqual(["stack up", "lock release"]);
    expect(h.calls.filter((call) => call.startsWith("docker rm"))).toHaveLength(1);
  });

  it("gives the secret of the declared access to the gateway, and a placeholder to the agent, in API key mode (witness of the issue; #256, A5)", async () => {
    const h = host({ env: { ANTHROPIC_API_KEY: "sk-ant-api-fake" } });
    const rules: unknown[] = [];
    h.docker.startGateway = async (_, __, found) => void rules.push(found.relay?.credential);
    writeFileSync(join(h.root, `results/configurations/${ID}.json`), JSON.stringify(configuration({ access: { mode: "api-key", offer: "API" } })));
    await agentRun(h, CONTROL);
    const run = h.calls.find((call) => call.startsWith("docker run")) as string;
    expect(run).toContain("-e ANTHROPIC_API_KEY=sk-ant-api03-placeholder ");
    expect(run).not.toContain("-e ANTHROPIC_API_KEY ");
    expect(run).not.toContain("CLAUDE_CODE_OAUTH_TOKEN");
    expect(run).not.toContain("sk-ant-api-fake");
    expect(rules.at(-1)).toEqual({ variable: "ANTHROPIC_API_KEY", header: "x-api-key" });
    const probe = h.calls.find((call) => call.startsWith("docker probe")) as string;
    expect(probe).toContain("api.anthropic.com");
  });

  it("limits the memory and the processes of the container, and names it to remove it (D5)", async () => {
    const h = host();
    await agentRun(h, CONTROL);
    const run = h.calls.find((call) => call.startsWith("docker run")) as string;
    expect(run).toMatch(/--memory \S+ /);
    expect(run).toMatch(/--pids-limit \d+ /);
    expect(run).toMatch(/--name agent-run-/);
    expect(run).not.toContain("--rm");
  });

  it("counts a run stopped at the ceiling, with its mention", async () => {
    const h = host({ agent: { exit: { stoppedAtCeiling: true, exitCode: 143 } } });
    const result = (await agentRun(h, CONTROL)) as { runDir: string };
    expect(readJson<AgentRunRecord>(h, `${result.runDir}/provenance/agent-run.json`).stoppedAtCeiling).toBe(true);
  });
});

describe("a counted run (B2, B4)", () => {
  it("leaves a trace before the agent starts, and lists the run in the configuration in the same commit as the output", async () => {
    const h = host();
    const result = await agentRun(h, COUNTED);
    expect(result).toMatchObject({ status: "done", runDir: `${DIRECTORY}/run-01` });
    const start = h.calls.findIndex((call) => call.startsWith("git start agent-run/claude-code-without-framing/run-01"));
    const run = h.calls.findIndex((call) => call.startsWith("docker run"));
    expect(start).toBeGreaterThan(-1);
    expect(start).toBeLessThan(run);
    expect(readJson<ConfigurationFile>(h, `results/configurations/${ID}.json`).runs).toEqual([`${DIRECTORY}/run-01`]);
    expect(h.calls.find((call) => call.startsWith("git commit"))).toContain(`results/configurations/${ID}.json`);
  });

  it("lists a substituted run apart, with its output (C4)", async () => {
    const h = host({ gatewayLog: substitutedRelay() });
    await agentRun(h, COUNTED);
    const file = readJson<ConfigurationFile>(h, `results/configurations/${ID}.json`);
    expect([file.runs, file.substituted]).toEqual([[], [`${DIRECTORY}/run-01`]]);
  });
});

describe("an interruption (witness of the issue, D1 to D4)", () => {
  it("removes the container, releases the lock, restarts the stack, and notes the run with its partial journal, without output", async () => {
    const partial = TRIAL_JOURNAL.split("\n").slice(0, 12).join("\n");
    const h = host({ agent: { journal: `${partial}\n{"type":"assist`, during: (fake) => fake.emit("SIGINT") } });
    const result = await agentRun(h, COUNTED);
    expect(result).toMatchObject({ status: "done", outcome: { kind: "interrupted", signal: "SIGINT" } });
    const recordDir = `results/interruptions/${ID}/run-01`;
    expect(files(h.root, recordDir)).toEqual([`${recordDir}/gateway.jsonl`, `${recordDir}/interruption.json`, `${recordDir}/isolation.txt`, `${recordDir}/session.jsonl`]);
    expect(files(h.root, DIRECTORY)).toEqual([]);
    const record = readJson<InterruptionRecord & Record<string, unknown>>(h, `${recordDir}/interruption.json`);
    expect(record).toMatchObject({ format: "interruption/1", configuration: ID, run: "run-01", cause: "interrupted", signal: "SIGINT", journal: { file: "session.jsonl" }, droppedLastLine: true });
    expect(readJson<ConfigurationFile>(h, `results/configurations/${ID}.json`).interruptions).toEqual([recordDir]);
    expect(h.calls.filter((call) => call.startsWith("docker rm"))).toHaveLength(1);
    expect(h.calls.slice(-2)).toEqual(["stack up", "lock release"]);
  });

  it("notes a terminal closed (SIGHUP) the same way", async () => {
    const h = host({ agent: { during: (fake) => fake.emit("SIGHUP") } });
    expect(await agentRun(h, COUNTED)).toMatchObject({ outcome: { kind: "interrupted", signal: "SIGHUP" } });
  });

  it("notes a sleep of the machine during the agent as an interruption (D4)", async () => {
    const h = host({ slept: true });
    const fixedNow = h.now;
    let calls = 0;
    // Le journal de pmset de l'hôte factice note une veille à 08:00:30 UTC.
    h.now = () => (calls++ === 0 ? new Date("2026-12-10T08:00:00Z") : new Date(Math.max(fixedNow().getTime(), Date.parse("2026-12-10T08:01:00Z"))));
    expect(await agentRun(h, COUNTED)).toMatchObject({ outcome: { kind: "interrupted", signal: "sleep" } });
  });

  it("finishes a run whose agent has ended when the signal comes: the result is never discarded (D2)", async () => {
    const h = host();
    const commit = h.repo.commit;
    let signalled = false;
    h.repo.commit = (paths, message) => {
      if (!signalled) {
        signalled = true;
        h.emit("SIGINT");
      }
      return commit(paths, message);
    };
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "done", outcome: { kind: "run" } });
    expect(files(h.root, `${DIRECTORY}/run-01/candidate`)).toEqual([`${DIRECTORY}/run-01/candidate/package.json`]);
  });

  it("leaves no record for a signal before the agent starts, and still restarts the stack and releases the lock", async () => {
    const h = host();
    const stop = h.stack.stop;
    h.stack.stop = async () => {
      await stop();
      h.emit("SIGINT");
    };
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "aborted" });
    expect(h.calls.some((call) => call.startsWith("docker run") || call.startsWith("git commit") || call.startsWith("git start"))).toBe(false);
    expect(h.calls.slice(-2)).toEqual(["stack up", "lock release"]);
  });
});

describe("a bench failure during a run (C8 of #233, D5)", () => {
  it("writes a bench record with its reason and its diagnostic when the bench lock is lost", async () => {
    const h = host({ agent: { during: (fake) => void (fake.lockLost = true) } });
    const result = await agentRun(h, COUNTED);
    expect(result).toMatchObject({ outcome: { kind: "bench", reason: "bench-lock-lost" } });
    const recordDir = `results/interruptions/${ID}/run-01`;
    const record = readJson<InterruptionRecord>(h, `${recordDir}/interruption.json`);
    expect(record).toMatchObject({ cause: "bench", bench: { reason: "bench-lock-lost", diagnostic: { file: "diagnostic.txt" } } });
    expect(readFileSync(join(h.root, recordDir, "diagnostic.txt"), "utf8")).not.toBe("");
  });

  it("writes a bench record when Docker did not answer during the agent (D5)", async () => {
    const h = host({ agent: { exit: { dockerFailure: "Docker did not answer within 120000 ms, the bench killed the command: docker inspect" } } });
    expect(await agentRun(h, COUNTED)).toMatchObject({ outcome: { kind: "bench", reason: "docker-unresponsive" } });
  });

  it("keeps an interruption an interruption when removing the container then meets a mute Docker: the first stop wins (review of #234)", async () => {
    const h = host({ agent: { during: (fake) => fake.emit("SIGINT"), exit: { dockerFailure: "Docker did not answer within 120000 ms, the bench killed the command: docker rm --force" } } });
    expect(await agentRun(h, COUNTED)).toMatchObject({ outcome: { kind: "interrupted", signal: "SIGINT" } });
  });

  it("keeps a lost lock a bench failure when a signal comes after it", async () => {
    const h = host({
      agent: {
        during: (fake) => {
          fake.lockLost = true;
        },
      },
    });
    const run = h.docker.runAgent;
    h.docker.runAgent = async (launch) => {
      const exit = await run(launch);
      await new Promise((resolve) => setTimeout(resolve, 20));
      h.emit("SIGINT");
      return exit;
    };
    expect(await agentRun(h, COUNTED)).toMatchObject({ outcome: { kind: "bench", reason: "bench-lock-lost" } });
  });

  it("writes a bench record for a session that never opened (C2)", async () => {
    const h = host({ agent: { journal: "", exit: { exitCode: 1 } } });
    expect(await agentRun(h, COUNTED)).toMatchObject({ outcome: { kind: "bench", reason: "session-not-started" } });
  });
});

describe("the recovery of a launch killed without record (D3)", () => {
  it("notes the run as interrupted, signal unknown, at the last write of its journal, and removes its container", async () => {
    const h0 = host();
    const journalPath = join(h0.temp("mb-journal-"), "session.jsonl");
    writeFileSync(journalPath, TRIAL_JOURNAL.split("\n").slice(0, 5).join("\n"));
    const state = { configuration: ID, run: "run-01", mode: "counted" as const, phase: "agent" as const, container: "agent-run-claude-code-without-framing-run-01", workDir: h0.temp("mb-work-"), journalPath, startedAt: "2026-12-10T07:00:00.000Z", runDir: `${DIRECTORY}/run-01`, recordDir: `results/interruptions/${ID}/run-01`, configurationPath: `results/configurations/${ID}.json`, kit: configuration().kit, toolVersion: "2.1.332 (Claude Code)", benchCommit: "c0ffee", image: "migrabench-agent-claude-code" };
    const h = host({ state });
    const result = await recoverRun(h);
    expect(result).toMatchObject({ status: "done", outcome: { kind: "interrupted", signal: "unknown" } });
    expect(readJson<InterruptionRecord>(h, `results/interruptions/${ID}/run-01/interruption.json`)).toMatchObject({ signal: "unknown", cause: "interrupted" });
    expect(h.calls).toContain("docker rm agent-run-claude-code-without-framing-run-01");
    expect(h.state.read()).toBeUndefined();
  });

  it("finishes again a run killed after its files were written, a symbolic link of the delivery included (review of #234)", async () => {
    const h = host({ agent: { files: { "nouvelle-application/package.json": "{}\n" } } });
    const commit = h.repo.commit;
    let killed = true;
    h.repo.commit = (paths, message) => {
      if (killed) {
        killed = false;
        throw new Error("killed before the commit");
      }
      return commit(paths, message);
    };
    const run = h.docker.runAgent;
    h.docker.runAgent = async (launch) => {
      const exit = await run(launch);
      symlinkSync("package.json", join(launch.workDir, "nouvelle-application/link.json"));
      return exit;
    };
    await expect(agentRun(h, COUNTED)).rejects.toThrow("killed before the commit");
    expect(await recoverRun(h)).toMatchObject({ status: "done", outcome: { kind: "run" } });
    expect(files(h.root, `${DIRECTORY}/run-01/candidate`)).toEqual([`${DIRECTORY}/run-01/candidate/package.json`]);
  });
});

describe("the files versioned by a run", () => {
  it("records the image id and the version of the tool read in the journal (step 8)", async () => {
    const h = host();
    const result = (await agentRun(h, CONTROL)) as { runDir: string };
    expect(readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`)).toMatchObject({ image: { name: "migrabench-agent-claude-code", id: "sha256:image-of-the-test" }, journalToolVersion: "2.1.332" });
  });

  it("records the Docker VM and the absolute limits of the container in every record (#250)", async () => {
    const h = host();
    const result = (await agentRun(h, COUNTED)) as { runDir: string };
    expect(readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`)).toMatchObject({ container: { memoryBytes: 6162665472, pidsLimit: 4096 }, docker: { vmMemoryBytes: 8216887296, desktop: "Docker Desktop 4.55.0 (213807)" } });
  });
});
