// Le kit de cadrage dans agent-run (#312, spec 07, « Le kit de cadrage » ;
// revue de conception, cas 10, 12 et 13) : empreintes face à `framingKit`,
// skills déposés dans le seul dossier de l'outil, liste attendue par la
// sonde d'isolement, identifiants des images de la pile, relevé de la VM.
// Les skills et la notice sont ceux du dépôt.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { depositSkills, DOCKER_VM_FILE, framingKitProblems, kitCampaignPathOf, PROVIDED_STACK_IMAGES_FILE, parseProvidedStackImages, readDockerVmRecord, recordDockerVm, skillListing } from "../../../runner/agent-run/framing.ts";
import { ANTIGRAVITY_CLI } from "../../../runner/agents/antigravity-cli.ts";
import { CLAUDE_CODE } from "../../../runner/agents/claude-code.ts";
import type { FramingFiles, FramingKit } from "../../../score/configuration.ts";
import { cited, sha256 } from "../../../shared/digest.ts";
import { ROOT } from "../../../shared/root.ts";
import { type FakeHost, fakeHost, type FakeOptions, VM_OF_04_12 } from "./fake-host.ts";

const SKILLS = ["inventaire-struts", "migration-ecran"];
const text = (name: string) => readFileSync(join(ROOT, `prompts/framing/skills/${name}/SKILL.md`), "utf8");
const FILES: FramingFiles = { skills: Object.fromEntries(SKILLS.map((name) => [name, { "SKILL.md": cited(sha256(text(name))) }])), notice: cited(sha256("n")), providedStack: { a: cited(sha256("a")) } };
const KIT: FramingKit = { skills: { a: "sha256:1", b: "sha256:2" }, notice: "sha256:3", providedStack: "sha256:4" };

const made: string[] = [];
const hosts: FakeHost[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  for (const host of hosts.splice(0)) host.dispose();
});
const temp = () => (made.push(mkdtempSync(join(tmpdir(), "mb-framing-"))), made.at(-1) as string);
const host = (options: FakeOptions = {}) => (hosts.push(fakeHost(options)), hosts.at(-1) as FakeHost);

describe("the digests of the framing kit (case 10)", () => {
  it("are those the configuration declares", () => {
    expect(framingKitProblems(KIT, KIT)).toEqual([]);
  });

  it("name each part that differs: a skill, a skill added or missing, the notice, the stack (witnesses)", () => {
    const problems = (actual: FramingKit) => framingKitProblems(KIT, actual);
    expect(problems({ ...KIT, skills: { ...KIT.skills, a: "sha256:9" } })).toEqual(["framing kit, skill a: the files give sha256:9, where the configuration declares sha256:1"]);
    expect(problems({ ...KIT, skills: { ...KIT.skills, c: "sha256:9" } })).toEqual(["framing kit, skill c: the files give sha256:9, where the configuration declares none"]);
    expect(problems({ ...KIT, skills: { a: "sha256:1" } })).toEqual(["framing kit, skill b: the files give none, where the configuration declares sha256:2"]);
    expect(problems({ ...KIT, notice: "sha256:9" })).toEqual(["framing kit, notice: the files give sha256:9, where the configuration declares sha256:3"]);
    expect(problems({ ...KIT, providedStack: "sha256:9" })).toEqual(["framing kit, providedStack: the files give sha256:9, where the configuration declares sha256:4"]);
    expect(framingKitProblems(undefined, KIT)).toEqual(["The configuration is framed and declares no framing kit"]);
  });
});

describe("the skills in /work", () => {
  it.each([
    [CLAUDE_CODE, ".claude", ".agents"],
    [ANTIGRAVITY_CLI, ".agents", ".claude"],
  ])("go to the folder of the tool alone, byte for byte (%#)", (adapter, own, other) => {
    const work = temp();
    depositSkills(ROOT, work, adapter.skillsDirectory as string, FILES);
    for (const name of SKILLS) expect(readFileSync(join(work, own, "skills", name, "SKILL.md"), "utf8")).toBe(text(name));
    expect(existsSync(join(work, other))).toBe(false);
  });

  it("are listed as sha256sum lists them, sorted by path", () => {
    const work = temp();
    depositSkills(ROOT, work, ".claude/skills", FILES);
    const shown = spawnSync("sh", ["-c", "find .claude -type f -exec shasum -a 256 {} + | LC_ALL=C sort -k2"], { cwd: work, encoding: "utf8" });
    expect(skillListing(".claude/skills", FILES)).toBe(shown.stdout.trim());
    expect(shown.stdout.trim().split("\n")).toHaveLength(2);
  });
});

describe("the images of the provided stack", () => {
  const images = { application: `sha256:${"1".repeat(64)}`, archive: `sha256:${"2".repeat(64)}` };
  it("are read from their versioned file", () => {
    expect(parseProvidedStackImages(JSON.stringify({ format: "provided-stack-images/1", ...images }))).toEqual(images);
  });
  it("refuse another format or an identifier that is not a digest (witnesses)", () => {
    expect(() => parseProvidedStackImages(JSON.stringify({ format: "x", ...images }))).toThrow(`${PROVIDED_STACK_IMAGES_FILE}: format must be provided-stack-images/1`);
    expect(() => parseProvidedStackImages(JSON.stringify({ format: "provided-stack-images/1", ...images, archive: "latest" }))).toThrow(`${PROVIDED_STACK_IMAGES_FILE}: archive must be the sha256 identifier of an image`);
  });
});

describe("the kit campaign of a configuration", () => {
  it("is the one of the AS-IS without framing, and the one of the second freeze with it", () => {
    expect(kitCampaignPathOf({ framing: "without-framing" })).toBe("prompts/as-is/campaign.json");
    expect(kitCampaignPathOf({ framing: "with-framing" })).toBe("prompts/framing/campaign.json");
  });
});

describe("the reading of the Docker VM (case 12)", () => {
  it("writes the number of processors once, for Karim to commit", async () => {
    const h = host({ vm: { ...VM_OF_04_12, ncpu: 14 } });
    expect(await recordDockerVm(h)).toEqual({ status: "written", path: DOCKER_VM_FILE });
    expect(readDockerVmRecord(h.root)).toEqual({ ...VM_OF_04_12, ncpu: 14 });
    expect(h.calls.filter((call) => call.startsWith("git"))).toEqual([]);
    expect(await recordDockerVm(h)).toEqual({ status: "refused", problems: [`${DOCKER_VM_FILE} exists: the reading is fixed`] });
  });

  it("refuses a VM that gives no number of processors, or that is not the one of the AS-IS kit (witnesses)", async () => {
    expect(await recordDockerVm(host({ vm: VM_OF_04_12 }))).toEqual({ status: "refused", problems: ["Docker gives no number of processors for its VM"] });
    const other = host({ vm: { ...VM_OF_04_12, memoryBytes: 1, ncpu: 14 } });
    expect(await recordDockerVm(other)).toMatchObject({ status: "refused", problems: [expect.stringContaining("The Docker VM has 1 bytes of memory")] });
    expect(await recordDockerVm(host({ vm: { ...VM_OF_04_12, desktop: "Docker Desktop 4.56.0", ncpu: 14 } }))).toMatchObject({ status: "refused", problems: [expect.stringContaining("Docker Desktop 4.56.0")] });
  });

  it("gives nothing without its file, and refuses a malformed one", () => {
    const h = host();
    expect(readDockerVmRecord(h.root)).toBeUndefined();
    mkdirSync(join(h.root, "prompts/framing"), { recursive: true });
    writeFileSync(join(h.root, DOCKER_VM_FILE), JSON.stringify({ format: "docker-vm/1", memoryBytes: 1, desktop: "x" }));
    expect(() => readDockerVmRecord(h.root)).toThrow(`${DOCKER_VM_FILE} gives no memory, number of processors and version of Docker Desktop`);
  });
});
