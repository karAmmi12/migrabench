// Lecteur et sonde du chargement des skills (#324), selon le protocole figé
// fixtures/agent-probes/skill-loading/protocole.md. Les journaux sont ceux des
// deux outils, écrits pendant la répétition hors réseau du 14/12 (commit
// e88c1e9, rehearsal/20261214/) : vrais outils, faux modèle.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { probeSkillLoading } from "../scripts/probe-skill-loading.ts";
import { PROBE_DIRECTORY, readTrace, SKILL_NAME, skillValue, verdict } from "../scripts/skill-loading.ts";
import { cited, sha256 } from "../shared/digest.ts";
import { RELAY_LOG } from "./score/relay-fixtures.ts";
import { configuration, fakeHost, type FakeHost, type FakeOptions, TOKEN, VM_OF_04_12 } from "./runner/agent-run/fake-host.ts";

const text = (name: string) => readFileSync(join(PROBE_DIRECTORY, name), "utf8");
const SKILL = text("skill/SKILL.md");
const PROMPT = text("prompt.md");
const VALUE = skillValue(SKILL);
const journal = (tool: string, scenario: string) => text(`rehearsal/20261214/${tool}/${scenario}/session.jsonl`);

describe("the frozen protocol", () => {
  it("has its value in the body of the skill only, and a prompt that names neither the skill nor its folder", () => {
    const [, header = ""] = SKILL.split("---\n");
    expect(header).toContain(`name: ${SKILL_NAME}`);
    expect(header).not.toContain(VALUE);
    expect(PROMPT).not.toContain(VALUE);
    for (const word of [SKILL_NAME, "skill", ".claude", ".agents"]) expect(PROMPT.toLowerCase()).not.toContain(word);
  });
});

describe.each(["claude-code", "antigravity-cli"] as const)("the trace of a skill in a journal of %s", (tool) => {
  it("sees the value of a skill loaded from the list of the tool", () => {
    expect(readTrace(tool, journal(tool, "load"), VALUE)).toEqual({ valuePresent: true, loadCalled: true, foundByExploring: false });
  });

  it("sees nothing when the skill is listed and not loaded", () => {
    expect(readTrace(tool, journal(tool, "ignore"), VALUE)).toEqual({ valuePresent: false, loadCalled: false, foundByExploring: false });
  });

  it("tells a skill found by listing the files", () => {
    expect(readTrace(tool, journal(tool, "explore"), VALUE)).toEqual({ valuePresent: true, loadCalled: true, foundByExploring: true });
  });
});

describe("the result of a tool", () => {
  const absent = { valuePresent: false, loadCalled: false, foundByExploring: false };
  const loaded = { valuePresent: true, loadCalled: true, foundByExploring: false };
  const launch = (trace: typeof absent, evaluable = true) => ({ evaluable, trace });

  it("is « chargé » only with the value in the attempt and not in the witness", () => {
    expect(verdict(launch(loaded), launch(absent))).toBe("chargé");
    expect(verdict(launch(absent), launch(absent))).toBe("non chargé");
  });

  it("is « non concluant » in any other case", () => {
    expect(verdict(launch({ ...loaded, foundByExploring: true }), launch(absent))).toBe("non concluant");
    expect(verdict(launch(loaded), launch(loaded))).toBe("non concluant");
    expect(verdict(launch(loaded, false), launch(absent))).toBe("non concluant");
    expect(verdict(launch(absent, false), launch(absent))).toBe("non concluant");
    expect(verdict(launch(loaded), launch(absent, false))).toBe("non concluant");
    expect(verdict(launch(loaded), undefined)).toBe("non concluant");
  });
});

// La sonde entière sur l'hôte factice d'agent-run : aucun conteneur, aucun
// modèle. Les relevés des runs sont des copies d'un vrai relevé, où ce que
// l'hôte factice fixe autrement est remplacé : image, limites, commit.
const IMAGE = { present: true, id: "sha256:image-of-the-test", dockerfileDigest: cited(sha256("FROM node\n")) };
const OTHER_IMAGE = { ...IMAGE, id: "sha256:other" };
const RUNS = [1, 2, 3, 4, 5].map((rank) => `candidates/claude-code-without-framing/run-0${rank}`);
const OUT = `${PROBE_DIRECTORY}/claude-code`;

let host: FakeHost;
afterEach(() => host?.dispose());

function bench(options: FakeOptions = {}, change: (record: any, rank: number) => void = () => undefined): FakeHost {
  host = fakeHost({ image: IMAGE, ...options });
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(host.root, path)), { recursive: true });
    writeFileSync(join(host.root, path), content);
  };
  write(`${PROBE_DIRECTORY}/skill/SKILL.md`, SKILL);
  write(`${PROBE_DIRECTORY}/prompt.md`, PROMPT);
  write("results/configurations/claude-code-without-framing.json", JSON.stringify(configuration({ model: "claude-sonnet-5-5", effort: "high", annexModels: [], access: { mode: "subscription", offer: "Claude Pro" }, runs: RUNS })));
  RUNS.forEach((run, rank) => {
    const record = JSON.parse(readFileSync(`${run}/provenance/agent-run.json`, "utf8"));
    record.image = { ...record.image, id: IMAGE.id, dockerfileDigest: IMAGE.dockerfileDigest };
    change(record, rank);
    write(`${run}/provenance/agent-run.json`, JSON.stringify(record));
    write(`${run}/provenance/gateway.jsonl`, readFileSync(`${run}/provenance/gateway.jsonl`, "utf8"));
  });
  return host;
}
const agentCalls = () => host.calls.filter((call) => call.startsWith("docker run "));

describe("the probe of a tool", () => {
  it("launches the attempt then the witness with the command of the adapter, and versions redacted outputs", async () => {
    bench({ agent: { files: {}, journal: `${journal("claude-code", "load")}${TOKEN}\n` } });
    const result = await probeSkillLoading(host, "claude-code");

    expect(result).toMatchObject({ status: "done", result: "non concluant" });
    const [attempt, witness] = agentCalls();
    expect(agentCalls()).toHaveLength(2);
    for (const call of [attempt, witness]) {
      expect(call).toContain("--memory 6162665472 --pids-limit 4096");
      expect(call).toContain("-e CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-placeholder");
      expect(call).toContain(`claude -p ${PROMPT} --model claude-sonnet-5-5 --effort high --permission-mode bypassPermissions --output-format stream-json --verbose`);
      expect(call).toContain(IMAGE.id);
      expect(call).not.toContain(TOKEN);
    }
    expect(host.calls.some((call) => call.startsWith("docker build"))).toBe(false);
    const written = readFileSync(join(host.root, OUT, "essai/session.jsonl"), "utf8");
    expect(written).toContain(VALUE);
    expect(written).not.toContain(TOKEN);
    for (const name of ["essai", "temoin"]) for (const file of ["gateway.jsonl", "stderr.txt", "session.jsonl"]) expect(existsSync(join(host.root, OUT, name, file))).toBe(true);
    expect(JSON.parse(readFileSync(join(host.root, OUT, "releve.json"), "utf8"))).toMatchObject({ result: "non concluant", benchCommit: "c0ffee", image: { id: IMAGE.id } });
    expect(host.calls.some((call) => call.startsWith("git commit"))).toBe(true);
    expect(host.calls.at(-1)).toBe("lock release");
  });

  it("puts the skill in the attempt only", async () => {
    const seen: boolean[] = [];
    bench({ agent: { files: {} } });
    const run = host.docker.runAgent;
    host.docker.runAgent = async (launch) => {
      seen.push(existsSync(join(launch.workDir, ".claude/skills", SKILL_NAME, "SKILL.md")));
      return run(launch);
    };
    await probeSkillLoading(host, "claude-code");
    expect(seen).toEqual([true, false]);
  });

  it("concludes « chargé » on a real journal of each kind", async () => {
    bench();
    const journals = ["load", "ignore"];
    host.docker.runAgent = async ({ journalPath, stderrPath }) => {
      writeFileSync(journalPath, journal("claude-code", journals.shift() as string));
      writeFileSync(stderrPath, "");
      return { exitCode: 0, stoppedAtCeiling: false, oomKilled: false };
    };
    expect(await probeSkillLoading(host, "claude-code")).toMatchObject({ status: "done", result: "chargé" });
  });

  it("refuses a second attempt, even after a launch killed before its record", async () => {
    bench({ agent: { files: {}, during: () => { throw new Error("killed"); } } });
    await expect(probeSkillLoading(host, "claude-code")).rejects.toThrow("killed");
    expect(await probeSkillLoading(host, "claude-code")).toMatchObject({ status: "refused", problems: [expect.stringContaining("one attempt")] });
    expect(agentCalls()).toHaveLength(1);
  });

  it("does not launch the witness after an interruption", async () => {
    bench({ agent: { files: {}, during: (fake) => fake.emit("SIGINT") } });
    expect(await probeSkillLoading(host, "claude-code")).toMatchObject({ status: "done", result: "non concluant" });
    expect(agentCalls()).toHaveLength(1);
  });

  it.each<[string, FakeOptions, Parameters<typeof bench>[1], string]>([
    ["another image", { image: OTHER_IMAGE }, undefined, "image"],
    ["another version", { toolVersion: "2.1.333 (Claude Code)" }, undefined, "toolVersion"],
    ["another Docker VM", { vm: { ...VM_OF_04_12, desktop: "Docker Desktop 4.56.0" } }, undefined, "desktop"],
    ["runs that do not agree", {}, (record, rank) => { if (rank === 3) record.ceilingMs = 1; }, "ceilingMs"],
    ["a modified tree", { dirty: [" M a"] }, undefined, "modified"],
    ["no token", { env: { MIGRABENCH_CAMPAIGN_ACCOUNT: "a@b.c" } }, undefined, "CLAUDE_CODE_OAUTH_TOKEN"],
  ])("refuses %s before any launch", async (_, options, change, problem) => {
    bench(options, change);
    expect(await probeSkillLoading(host, "claude-code")).toMatchObject({ status: "refused", problems: expect.arrayContaining([expect.stringContaining(problem)]) });
    expect(agentCalls()).toEqual([]);
    expect(existsSync(join(host.root, OUT))).toBe(false);
  });

  it("only checks with --check", async () => {
    bench({ gatewayLog: RELAY_LOG });
    expect(await probeSkillLoading(host, "claude-code", { checkOnly: true })).toEqual({ status: "checked" });
    expect(agentCalls()).toEqual([]);
    expect(existsSync(join(host.root, OUT))).toBe(false);
  });
});
