// `framingKit` d'une configuration cadrée (spec 07, « Le kit de cadrage » ;
// revue de conception de #310, point 10, changé par Karim le 16/12 : le score
// recalcule les empreintes depuis les fichiers versionnés).
//
// Fixtures : les configurations et relevés d'agent-run de
// tests/score/agent-records.ts (vrai relevé du run de contrôle
// 20261204T134901Z), sur la campagne 20261203-25755f0 ; les fichiers du kit
// de cadrage sont donnés par leur sha256, les skills n'existant pas encore
// (S4, #313).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { framingFiles } from "../../score/configuration-git.ts";
import type { VersionedMeasure } from "../../score/campaign-file.ts";
import { checkConfiguration, checkConfigurationHistory, checkSameKit, type ConfigurationFile, type ConfigurationTree, type FramingFiles, type FramingKit, framingKitOf, measuredPath, treeDigest } from "../../score/configuration.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { agentRunText, configurationFile, TRIAL_JOURNAL, tree } from "./agent-records.ts";
import { RELAY_LOG } from "./relay-fixtures.ts";
import { asRun, CAMPAIGN_25755F0, campaign25755f0, type Input, MIGRATED, versionedMeasures } from "./score-variants.ts";

const campaign = campaign25755f0();
const ID = "claude-code-with-framing";
const DIRECTORY = "candidates/claude-code-with-framing";
const run = (n: number) => `${DIRECTORY}/run-${n}`;
const measured = (n: number): VersionedMeasure => {
  const input = asRun(campaign.references[n % 5] as Input, measuredPath(run(n)), `20261204T00000${n}Z-25755f0-candidates-claude-code-with-framing-run-${n}`, MIGRATED);
  return { path: `results/counted/${input.measure.measureId}`, input };
};
const digest = (text: string) => cited(sha256(text));

const FILES: FramingFiles = {
  skills: { "struts-inventory": { "SKILL.md": digest("inventaire") }, "screen-migration": { "SKILL.md": digest("migration"), "examples/form.md": digest("exemple") } },
  notice: digest("pile"),
  providedStack: { "prompts/framing/provided-stack.json": digest("description"), "runner/provided-stack/stack.ts": digest("code") },
};
const KIT = framingKitOf(FILES);

const framedTree = (files: FramingFiles | undefined, agentRun = (candidate: string) => withFramingKit(agentRunText(ID, candidate), KIT)): ConfigurationTree => ({
  ...tree(ID, [run(1), run(2)], { provenance: Object.fromEntries([run(1), run(2)].map((candidate) => [candidate, { journal: TRIAL_JOURNAL, agentRun: agentRun(candidate), gateway: RELAY_LOG }])) }),
  ...(files === undefined ? {} : { framing: files }),
});
function withFramingKit(text: string, kit: unknown): string {
  return JSON.stringify({ ...(JSON.parse(text) as object), framingKit: kit });
}
const framed = (overrides: Partial<ConfigurationFile> = {}) => configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)] }, { framing: "with-framing", framingKit: KIT, ...overrides });
const check = (file: ConfigurationFile, configurationTree: ConfigurationTree) => checkConfiguration(file, { path: CAMPAIGN_25755F0, campaign }, [...versionedMeasures(), measured(1), measured(2)], configurationTree);

describe("the digest of a framing file tree", () => {
  // Valeur relevée à part : `printf '[["SKILL.md","sha256:<sha256 de
  // inventaire>"]]' | shasum -a 256`, le sha256 de « inventaire » étant
  // 31de7e56…0531.
  it("is the sha256 of the sorted pairs of paths and digests, in JSON", () => {
    expect(treeDigest({ "SKILL.md": digest("inventaire") })).toBe("sha256:295c7f0b1eb7195e9589f39482c7222ad841af54f920689dcc214350945d7c0d");
    expect(treeDigest({ b: digest("1"), a: digest("2") })).toBe(treeDigest({ a: digest("2"), b: digest("1") }));
  });
});

describe("the framing kit of a framed configuration", () => {
  it("is accepted when it is the digests of the versioned files, repeated by each record", () => {
    expect(check(framed(), framedTree(FILES)).runs).toHaveLength(2);
  });

  it("refuses a skill touched after the kept attempt, a notice or a provided stack changed (witnesses)", () => {
    const changed: FramingFiles[] = [
      { ...FILES, skills: { ...FILES.skills, "struts-inventory": { "SKILL.md": digest("inventaire retouché") } } },
      { ...FILES, skills: { ...FILES.skills, "screen-migration": { "SKILL.md": digest("migration") } } },
      { ...FILES, notice: digest("autre pile") },
      { ...FILES, providedStack: { ...FILES.providedStack, "runner/provided-stack/stack.ts": digest("code modifié") } },
      { ...FILES, providedStack: { ...FILES.providedStack, "runner/provided-stack/extra.ts": digest("ajout") } },
    ];
    for (const files of changed) expect(() => check(framed(), framedTree(files)), JSON.stringify(files)).toThrow(`Configuration ${ID} declares a framing kit that is not the digests of the versioned framing files`);
  });

  it("refuses a framed configuration whose framing files are not read", () => {
    expect(() => check(framed(), framedTree(undefined))).toThrow(`Configuration ${ID} is framed and its framing files are not read`);
  });

  it("refuses a framed configuration without a framing kit, or with one of another shape (witnesses)", () => {
    const { framingKit: _, ...without } = framed();
    expect(() => check(without, framedTree(FILES))).toThrow(`Configuration ${ID} is framed and declares no framing kit`);
    for (const kit of [{ ...KIT, notice: "pile" }, { ...KIT, skills: { one: KIT.notice } }, { ...KIT, skills: { a: KIT.notice, b: KIT.notice, c: KIT.notice } }, { skills: KIT.skills, notice: KIT.notice }]) {
      expect(() => check(framed({ framingKit: kit as FramingKit }), framedTree(FILES)), JSON.stringify(kit)).toThrow(`Configuration ${ID} is framed and declares no framing kit`);
    }
  });

  it("refuses a framing kit on a configuration without framing (witness)", () => {
    const plain = configurationFile("claude-code-without-framing", "candidates/claude-code-without-framing", CAMPAIGN_25755F0, {}, { framingKit: KIT });
    expect(() => check(plain, tree("claude-code-without-framing", []))).toThrow("Configuration claude-code-without-framing is without framing and declares a framing kit");
  });

  it("refuses a framed run whose record does not repeat the framing kit, or repeats another (witnesses)", () => {
    expect(() => check(framed(), framedTree(FILES, (candidate) => agentRunText(ID, candidate)))).toThrow(`${run(1)}/provenance/agent-run.json was launched with framing kit undefined, where the configuration declares`);
    const other = { ...KIT, notice: digest("autre") };
    expect(() => check(framed(), framedTree(FILES, (candidate) => withFramingKit(agentRunText(ID, candidate), other)))).toThrow("was launched with framing kit");
  });

  it("refuses a record of a configuration without framing that carries a framing kit", () => {
    const plainId = "claude-code-without-framing";
    const plainDir = "candidates/claude-code-without-framing";
    const plainRun = `${plainDir}/run-1`;
    const input = asRun(campaign.references[1] as Input, measuredPath(plainRun), "20261204T000001Z-25755f0-candidates-claude-code-without-framing-run-1", MIGRATED);
    const plain = configurationFile(plainId, plainDir, CAMPAIGN_25755F0, { runs: [plainRun] });
    const plainTree = tree(plainId, [plainRun], { provenance: { [plainRun]: { journal: TRIAL_JOURNAL, agentRun: withFramingKit(agentRunText(plainId, plainRun), KIT) } } });
    expect(() => checkConfiguration(plain, { path: CAMPAIGN_25755F0, campaign }, [...versionedMeasures(), { path: `results/counted/${input.measure.measureId}`, input }], plainTree)).toThrow("was launched with framing kit");
  });
});

describe("the framing kit across configurations and versions", () => {
  it("is the same for the framed configurations of a campaign (witness)", () => {
    const plain = configurationFile("claude-code-without-framing", "candidates/claude-code-without-framing", CAMPAIGN_25755F0);
    const other = configurationFile("antigravity-cli-with-framing", "candidates/antigravity-cli-with-framing", CAMPAIGN_25755F0, {}, { framing: "with-framing", framingKit: { ...KIT, notice: digest("autre") } });
    expect(() => checkSameKit([plain, framed(), configurationFile("antigravity-cli-with-framing", "candidates/antigravity-cli-with-framing", CAMPAIGN_25755F0, {}, { framing: "with-framing", framingKit: KIT })])).not.toThrow();
    expect(() => checkSameKit([plain, framed(), other])).toThrow("Configuration antigravity-cli-with-framing declares framing kit");
  });

  it("is a declared field: it does not change after the first run (witness)", () => {
    const empty = { ...framed(), runs: [] };
    const later = { ...framed(), framingKit: { ...KIT, notice: digest("autre") } };
    const history = {
      file: "results/configurations/claude-code-with-framing.json",
      versions: [
        { commit: "a", text: JSON.stringify(empty) },
        { commit: "b", text: JSON.stringify(framed()) },
        { commit: "c", text: JSON.stringify(later) },
      ],
      modified: false,
      deleted: [],
      addedIn: () => "b",
      isAncestor: (ancestor: string, descendant: string) => ancestor <= descendant,
    };
    expect(() => checkConfigurationHistory(later, history)).toThrow("The declaration of results/configurations/claude-code-with-framing.json changes in c");
  });
});

describe("the Git reader of the framing files, on a throwaway repository", () => {
  const root = mkdtempSync(join(tmpdir(), "framing-files-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8" }).trim();
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  git("init", "-q");
  write("prompts/framing/skills/struts-inventory/SKILL.md", "inventaire");
  write("prompts/framing/skills/screen-migration/SKILL.md", "migration");
  write("prompts/framing/skills/screen-migration/examples/form.md", "exemple");
  write("prompts/framing/pile.md", "pile");
  write("prompts/framing/provided-stack.json", "description");
  write("prompts/framing/provided-stack-images.json", "images");
  write("prompts/framing/campaign.json", "kit");
  write("runner/provided-stack/stack.ts", "code");
  write("runner/provided-stack/files/application.Dockerfile", "dockerfile");
  write("fixtures/archive-service/server.ts", "archivage");
  write("fixtures/archive-service/Dockerfile", "measure stack only");
  git("add", "-A");
  git("commit", "-q", "-m", "kit");

  it("reads the skills, the notice and the files of the provided stack, by their sha256", () => {
    expect(framingFiles(root)).toEqual({
      skills: { "screen-migration": { "SKILL.md": digest("migration"), "examples/form.md": digest("exemple") }, "struts-inventory": { "SKILL.md": digest("inventaire") } },
      notice: digest("pile"),
      providedStack: {
        "fixtures/archive-service/server.ts": digest("archivage"),
        "prompts/framing/provided-stack-images.json": digest("images"),
        "prompts/framing/provided-stack.json": digest("description"),
        "runner/provided-stack/files/application.Dockerfile": digest("dockerfile"),
        "runner/provided-stack/stack.ts": digest("code"),
      },
    });
  });

  it("refuses a framing file that differs from its commit (witness)", () => {
    write("runner/provided-stack/stack.ts", "code modifié");
    try {
      expect(() => framingFiles(root)).toThrow("The framing files differ from their last commit: runner/provided-stack/stack.ts");
    } finally {
      git("checkout", "--", "runner/provided-stack/stack.ts");
    }
  });

  it("refuses a symbolic link to a folder, committed (witness, Gemini review of #333)", () => {
    symlinkSync("screen-migration", join(root, "prompts/framing/skills/linked"));
    git("add", "-A");
    git("commit", "-q", "-m", "linked skill");
    try {
      expect(() => framingFiles(root)).toThrow("prompts/framing/skills/linked is not a regular file");
    } finally {
      git("rm", "-q", "prompts/framing/skills/linked");
      git("commit", "-q", "-m", "unlink");
    }
  });

  it("counts only the files Git follows: an ignored file changes no digest (witness, Gemini review of #333)", () => {
    const before = framingFiles(root);
    write(".gitignore", "*.log\n");
    git("add", ".gitignore");
    git("commit", "-q", "-m", "ignore");
    write("runner/provided-stack/build.log", "local");
    write("prompts/framing/skills/struts-inventory/notes.log", "local");
    try {
      expect(framingFiles(root)).toEqual(before);
    } finally {
      rmSync(join(root, "runner/provided-stack/build.log"));
      rmSync(join(root, "prompts/framing/skills/struts-inventory/notes.log"));
    }
  });

  it("refuses a provided stack without one of its files, or without its code (witnesses, spec review of #310)", () => {
    for (const path of ["prompts/framing/provided-stack-images.json", "prompts/framing/provided-stack.json", "fixtures/archive-service/server.ts", "runner/provided-stack"]) {
      git("rm", "-q", "-r", path);
      git("commit", "-q", "-m", `without ${path}`);
      try {
        expect(() => framingFiles(root), path).toThrow(`The provided stack has no ${path}: its digest cannot be recomputed`);
      } finally {
        git("revert", "--no-edit", "HEAD");
      }
    }
  });

  it("refuses a framing file reached through a symbolic link (witness)", () => {
    // Commité : un lien non commité est déjà refusé comme un changement.
    symlinkSync(join(root, "prompts/framing/pile.md"), join(root, "prompts/framing/skills/struts-inventory/link.md"));
    git("add", "-A");
    git("commit", "-q", "-m", "link");
    try {
      expect(() => framingFiles(root)).toThrow("prompts/framing/skills/struts-inventory/link.md is not a regular file");
    } finally {
      git("rm", "-q", "prompts/framing/skills/struts-inventory/link.md");
      git("commit", "-q", "-m", "unlink");
    }
  });
});
