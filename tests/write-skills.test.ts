// L'agent auteur des skills (#313) sur l'hôte factice d'agent-run : aucun
// conteneur, aucun modèle. Les journaux sont de vrais journaux : celui de
// Claude Code à la répétition de #324, et celui de la passerelle pendant la
// sonde de #256. Le skill recevable est celui de la sonde, sous un autre nom.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { admissibility } from "../scripts/skill-admissibility.ts";
import { ATTEMPTS, AUTHOR_ISOLATION_SCRIPT, BRIEF, CONTROL_FILES, NOT_ATTEMPTS, SKILL_NAMES, writeSkills } from "../scripts/write-skills.ts";
import { FRAMING_SKILLS } from "../score/configuration-git.ts";
import { type AgentScript, fakeHost, type FakeHost, type FakeOptions, TOKEN } from "./runner/agent-run/fake-host.ts";
import { IMAGE, writeReferenceRuns } from "./runner/agent-run/reference-runs.ts";
import { substitutedRelay, unservedRelay } from "./score/relay-fixtures.ts";

const PROBE = "fixtures/agent-probes/skill-loading";
const SKILL = readFileSync(`${PROBE}/skill/SKILL.md`, "utf8");
const JOURNAL = readFileSync(`${PROBE}/rehearsal/20261214/claude-code/load/session.jsonl`, "utf8");
const FAILED = JOURNAL.replaceAll('"is_error":false', '"is_error":true');
const [INVENTORY, MIGRATION] = SKILL_NAMES;
const path = (name: string) => `skills/${name}/SKILL.md`;
const GOOD = Object.fromEntries(SKILL_NAMES.map((name) => [path(name), SKILL.replace("name: carnet-atelier", `name: ${name}`)]));
const BAD = { ...GOOD, [path(INVENTORY)]: `${GOOD[path(INVENTORY)]}\nUtilisez WebFetch.\n` };

let host: FakeHost;
const clean: string[] = [];
afterEach(() => {
  host?.dispose();
  for (const dir of clean.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function bench(agent: AgentScript = {}, options: FakeOptions = {}): FakeHost {
  host = fakeHost({ image: IMAGE, ...options });
  writeReferenceRuns(host);
  for (const file of [BRIEF, ...CONTROL_FILES]) {
    mkdirSync(dirname(join(host.root, file)), { recursive: true });
    writeFileSync(join(host.root, file), readFileSync(file));
  }
  next(agent);
  return host;
}
// Ce que fait l'agent au lancement suivant, sur le même dépôt.
function next(agent: AgentScript & { gatewayLog?: string | undefined; after?: (workDir: string) => void }) {
  const script = { files: GOOD, journal: JOURNAL, ...agent };
  if ("gatewayLog" in agent) host.docker.gatewayLog = async () => agent.gatewayLog;
  host.docker.runAgent = async ({ args, workDir, journalPath, stderrPath, abort }) => {
    host.calls.push(`docker run ${args.join(" ")}`);
    expect(readdirSync(workDir)).toEqual([]);
    for (const [file, content] of Object.entries(script.files)) {
      mkdirSync(dirname(join(workDir, file)), { recursive: true });
      writeFileSync(join(workDir, file), content);
    }
    writeFileSync(journalPath, script.journal);
    writeFileSync(stderrPath, "");
    script.during?.(host);
    agent.after?.(workDir);
    return { exitCode: abort.aborted ? 143 : 0, stoppedAtCeiling: false, oomKilled: false, ...script.exit };
  };
}
const record = (directory: string) => JSON.parse(readFileSync(join(host.root, directory, "record.json"), "utf8"));
const agentCalls = () => host.calls.filter((call) => call.startsWith("docker run "));
const read = (file: string) => readFileSync(join(host.root, file), "utf8");

describe("one attempt", () => {
  it("launches the author with the brief alone, in an empty /work, after the isolation probe", async () => {
    bench();
    expect(await writeSkills(host)).toMatchObject({ status: "done", verdict: "admissible", out: `${ATTEMPTS}/1` });

    const [call = ""] = agentCalls();
    expect(agentCalls()).toHaveLength(1);
    expect(call).toContain(`claude -p ${readFileSync(BRIEF, "utf8")} --model claude-sonnet-5-5 --effort high --permission-mode bypassPermissions`);
    expect(call).toContain("--memory 6162665472 --pids-limit 4096");
    expect(call).toContain(IMAGE.id);
    expect(call).not.toContain(TOKEN);
    expect(call.match(/--mount/g)).toHaveLength(1);
    const probe = host.calls.findIndex((entry) => entry.startsWith("docker probe"));
    expect(probe).toBeGreaterThan(-1);
    expect(probe).toBeLessThan(host.calls.indexOf(call));
    // Une passerelle neuve : le journal de l'agent ne porte pas la sonde.
    expect(host.calls.slice(probe, host.calls.indexOf(call)).some((entry) => entry.startsWith("gateway start"))).toBe(true);
    expect(host.calls.some((entry) => entry.startsWith("docker build") || entry.startsWith("stack"))).toBe(false);
    expect(host.calls.at(-1)).toBe("lock release");
  });

  it("versions the raw output, its record, and keeps the admissible skills byte for byte", async () => {
    bench({ files: { ...GOOD, [`skills/${MIGRATION}/references/exemple.md`]: "Un exemple.\n", "notes.md": "brouillon\n" }, journal: `${JOURNAL}${JSON.stringify({ type: "system", note: TOKEN })}\n` });
    await writeSkills(host);
    const out = `${ATTEMPTS}/1`;
    for (const file of ["session.jsonl", "gateway.jsonl", "stderr.txt", "isolation.txt", "launch.json", "record.json", "work/notes.md"]) expect(existsSync(join(host.root, out, file)), file).toBe(true);
    expect(read(`${out}/session.jsonl`)).not.toContain(TOKEN);
    expect(record(out)).toMatchObject({ verdict: "admissible", refusals: [], benchCommit: "c0ffee", tool: "claude-code", model: "claude-sonnet-5-5", effort: "high", image: { id: IMAGE.id } });
    expect(readdirSync(join(host.root, FRAMING_SKILLS)).toSorted()).toEqual([...SKILL_NAMES].toSorted());
    for (const file of [path(INVENTORY), path(MIGRATION), `skills/${MIGRATION}/references/exemple.md`]) expect(read(`prompts/framing/${file}`)).toBe(read(`${out}/work/${file}`));
    expect(host.calls.find((call) => call.startsWith("git commit"))).toContain(`${out} ${FRAMING_SKILLS}`);
  });

  it("refuses an inadmissible attempt, versions it and keeps nothing", async () => {
    bench({ files: BAD });
    expect(await writeSkills(host)).toMatchObject({ status: "done", verdict: "refused", refusals: [{ motive: 4 }] });
    expect(existsSync(join(host.root, FRAMING_SKILLS))).toBe(false);
    expect(read(`${ATTEMPTS}/1/work/${path(INVENTORY)}`)).toBe(BAD[path(INVENTORY)]);
  });

  it("only checks with --check", async () => {
    bench();
    expect(await writeSkills(host, { checkOnly: true })).toEqual({ status: "checked", attempt: 1 });
    expect(agentCalls()).toEqual([]);
    expect(existsSync(join(host.root, ATTEMPTS))).toBe(false);
  });
});

describe("a session that is not evaluable counts and is never kept", () => {
  it.each<[string, Parameters<typeof next>[0]]>([
    ["a signal", { during: (fake) => fake.emit("SIGINT") }],
    ["the ceiling", { exit: { stoppedAtCeiling: true, exitCode: 143 } }],
    ["an exit code", { exit: { exitCode: 1 } }],
    ["a memory kill", { exit: { oomKilled: true } }],
    ["a result in error", { journal: FAILED }],
    ["a journal without a result", { journal: `${JOURNAL.split("\n")[0]}\n` }],
    ["another model", { gatewayLog: substitutedRelay() }],
    ["a gateway whose log is lost", { gatewayLog: undefined }],
    ["Docker without an answer", { exit: { dockerFailure: "no answer" } }],
    ["a signal before the first full answer", { gatewayLog: unservedRelay(502), during: (fake) => fake.emit("SIGINT") }],
  ])("%s", async (_, agent) => {
    bench();
    next(agent);
    expect(await writeSkills(host)).toMatchObject({ status: "done", verdict: "not-evaluable", out: `${ATTEMPTS}/1` });
    expect(existsSync(join(host.root, FRAMING_SKILLS))).toBe(false);
    expect(await writeSkills(host, { checkOnly: true })).toEqual({ status: "checked", attempt: 2 });
  });

  it("a machine that slept", async () => {
    bench({}, { slept: true });
    // La veille relevée par l'hôte factice tombe à 08:00:30 UTC.
    let clock = Date.parse("2026-12-10T08:00:00Z");
    host.now = () => new Date((clock += 20_000));
    expect(await writeSkills(host)).toMatchObject({ verdict: "not-evaluable" });
  });
});

describe("what is not an attempt is versioned apart", () => {
  it("a session where the model never answered", async () => {
    bench();
    next({ gatewayLog: unservedRelay(429), exit: { exitCode: 1 } });
    const result = await writeSkills(host);
    expect(result).toMatchObject({ status: "done", verdict: "never-answered" });
    if (result.status !== "done") throw new Error("not done");
    expect(dirname(result.out)).toBe(NOT_ATTEMPTS);
    expect(record(result.out)).toMatchObject({ verdict: "never-answered" });
    expect(existsSync(join(host.root, ATTEMPTS, "1"))).toBe(false);
    expect(await writeSkills(host, { checkOnly: true })).toEqual({ status: "checked", attempt: 1 });
  });

  it("an isolation probe that fails, before any agent", async () => {
    bench({}, { probeCode: 1 });
    const result = await writeSkills(host);
    expect(result).toMatchObject({ status: "done", verdict: "not-isolated" });
    if (result.status !== "done") throw new Error("not done");
    expect(dirname(result.out)).toBe(NOT_ATTEMPTS);
    expect(read(`${result.out}/isolation.txt`)).toContain("<HOME>");
    expect(agentCalls()).toEqual([]);
  });
});

describe("between two attempts", () => {
  it("stops after three attempts, all versioned", async () => {
    bench({ files: BAD });
    for (const n of [1, 2, 3]) expect(await writeSkills(host)).toMatchObject({ verdict: "refused", out: `${ATTEMPTS}/${n}` });
    expect(await writeSkills(host)).toMatchObject({ status: "refused", problems: [expect.stringContaining("three attempts")] });
    expect(agentCalls()).toHaveLength(3);
  });

  it("refuses to launch once an attempt is admissible", async () => {
    bench();
    await writeSkills(host);
    expect(await writeSkills(host)).toMatchObject({ status: "refused", problems: expect.arrayContaining([expect.stringContaining("admissible")]) });
  });

  it("counts a launch killed before its record", async () => {
    bench({ during: () => { throw new Error("killed"); } });
    await expect(writeSkills(host)).rejects.toThrow("killed");
    next({ files: BAD });
    expect(await writeSkills(host)).toMatchObject({ out: `${ATTEMPTS}/2` });
  });

  it.each([["the brief", BRIEF], ["the control", CONTROL_FILES[0]], ["the commands of the image", CONTROL_FILES[1]]])("refuses to change %s", async (_, file) => {
    bench({ files: BAD });
    await writeSkills(host);
    writeFileSync(join(host.root, file as string), `${read(file as string)}\n`);
    expect(await writeSkills(host)).toMatchObject({ status: "refused", problems: [expect.stringContaining("attempt 1")] });
  });

  it.each<[string, FakeOptions, string]>([
    ["a previous attempt that is not committed", { dirty: [`?? ${ATTEMPTS}/1/`] }, "modified"],
    ["no token", { env: { MIGRABENCH_CAMPAIGN_ACCOUNT: "a@b.c" } }, "CLAUDE_CODE_OAUTH_TOKEN"],
    ["another image", { image: { ...IMAGE, id: "sha256:other" } as never }, "image"],
    ["a held lock", { lockHeld: true }, "lock"],
  ])("refuses %s", async (_, options, problem) => {
    bench({}, options);
    expect(await writeSkills(host)).toMatchObject({ status: "refused", problems: expect.arrayContaining([expect.stringContaining(problem)]) });
    expect(agentCalls()).toEqual([]);
    expect(existsSync(join(host.root, ATTEMPTS))).toBe(false);
  });
});

describe("a skill that cannot be versioned as written is left to Karim", () => {
  it.each<[string, Parameters<typeof next>[0]]>([
    ["a secret, redacted", { files: { ...GOOD, [path(INVENTORY)]: `${GOOD[path(INVENTORY)]}\n${TOKEN}\n` } }],
    ["a symbolic link", { after: (workDir) => symlinkSync("/etc/passwd", join(workDir, `skills/${INVENTORY}/lien.md`)) }],
    ["a removed node_modules", { files: { ...GOOD, [`skills/${INVENTORY}/node_modules/a.js`]: "1\n" } }],
  ])("%s", async (_, agent) => {
    bench();
    next(agent);
    expect(await writeSkills(host)).toMatchObject({ verdict: "undecided" });
    expect(read(`${ATTEMPTS}/1/work/${path(INVENTORY)}`)).not.toContain(TOKEN);
    expect(existsSync(join(host.root, FRAMING_SKILLS))).toBe(false);
    expect(await writeSkills(host)).toMatchObject({ status: "refused", problems: [expect.stringContaining("undecided")] });
  });
});

// Le contrôle de /work de la sonde, joué par un vrai shell sur un vrai dossier.
it("the isolation probe wants an empty /work", () => {
  const dir = mkdtempSync(join(tmpdir(), "mb-author-work-"));
  clean.push(dir);
  const lines = AUTHOR_ISOLATION_SCRIPT.split("\n");
  const at = lines.findIndex((line) => line.startsWith("files="));
  const check = () => execFileSync("sh", ["-c", `status=0\n${lines.slice(at, at + 3).join("\n").replaceAll("/work |", `"${dir}" |`)}\necho "status $status"`], { encoding: "utf8" });
  expect(check()).toContain("status 0");
  writeFileSync(join(dir, "brief.md"), "");
  expect(check()).toMatch(/LEAK[\s\S]*status 1/);
});

// Les vraies tentatives du dépôt, une fois lancées par Karim.
it("the skills of the kit are those of the admissible attempt, byte for byte", () => {
  const attempts = existsSync(ATTEMPTS) ? readdirSync(ATTEMPTS).toSorted() : [];
  const kept = attempts.filter((name) => existsSync(join(ATTEMPTS, name, "record.json")) && JSON.parse(readFileSync(join(ATTEMPTS, name, "record.json"), "utf8")).verdict === "admissible");
  if (kept.length === 0) return expect(existsSync(FRAMING_SKILLS)).toBe(false);
  expect(kept).toEqual([attempts.at(-1)]);
  const tree = (root: string) => Object.fromEntries(SKILL_NAMES.flatMap((name) => readdirSync(join(root, name), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))).map((file) => [file.slice(root.length + 1), readFileSync(file, "utf8")]));
  const skills = tree(join(ATTEMPTS, kept[0] as string, "work/skills"));
  expect(tree(FRAMING_SKILLS)).toEqual(skills);
  // Les octets, qu'un décodage en UTF-8 pourrait confondre.
  for (const file of Object.keys(skills)) expect(readFileSync(join(FRAMING_SKILLS, file)).equals(readFileSync(join(ATTEMPTS, kept[0] as string, "work/skills", file))), file).toBe(true);
  expect(readdirSync(FRAMING_SKILLS).toSorted()).toEqual([...SKILL_NAMES].toSorted());
  expect(admissibility(Object.fromEntries(Object.entries(skills).map(([file, text]) => [`skills/${file}`, text])), SKILL_NAMES)).toEqual([]);
});
