// Immuabilité d'une configuration dans l'historique Git (spec de l'étape 6,
// « Configuration `configuration/2` » ; revue de conception de #233, points
// A2 à A4, validée par Karim le 04/12) : sur un historique donné en entrée,
// puis sur un dépôt jetable pour le lecteur Git.
//
// Fixtures construites (agent-records.ts, point I de la revue).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkConfigurationHistory, type ConfigurationFile, type ConfigurationHistory } from "../../score/configuration.ts";
import { configurationHistory, configurationTree } from "../../score/configuration-git.ts";
import { ROOT } from "../../shared/root.ts";
import { agentRunText, configurationFile, interruptionFolder, interruptionPath, TRIAL_JOURNAL } from "./agent-records.ts";

const ID = "claude-code-without-framing";
const DIRECTORY = `candidates/${ID}`;
const FILE = `results/configurations/${ID}.json`;
const CAMPAIGN = "results/campaigns/campaign.json";
const run = (n: number) => `${DIRECTORY}/run-${n}`;

// Historique linéaire : c0, c1, c2… ; `a` est ancêtre de `b` si son rang ne
// dépasse pas celui de `b`.
function history(versions: ConfigurationFile[], added: Record<string, number>, overrides: Partial<ConfigurationHistory> = {}): ConfigurationHistory {
  const rank = (commit: string) => Number(commit.slice(1));
  return {
    file: FILE,
    versions: versions.map((version, index) => ({ commit: `c${index * 10}`, text: JSON.stringify(version) })),
    modified: false,
    deleted: [],
    addedIn: (path) => {
      const at = added[path];
      if (at === undefined) throw new Error(`no commit for ${path}`);
      return `c${at}`;
    },
    isAncestor: (a, b) => rank(a) <= rank(b),
    ...overrides,
  };
}

const empty = configurationFile(ID, DIRECTORY, CAMPAIGN);
const withRuns = (overrides: Partial<ConfigurationFile> = {}) => configurationFile(ID, DIRECTORY, CAMPAIGN, { runs: [run(1)], interruptions: [interruptionPath(ID, "run-2")] }, overrides);

describe("the declarations of a configuration do not change after its first run (A3)", () => {
  it("take as declaration commit the last commit that changed a declared field, before every run", () => {
    const changedBefore = { ...empty, model: "claude-opus-5-5" };
    const found = checkConfigurationHistory(withRuns(), history([changedBefore, empty, withRuns()], { [run(1)]: 15, [interruptionPath(ID, "run-2")]: 12 }));
    expect(found).toEqual({ declarationCommit: "c10" });
  });

  it("let the list of runs and the campaign grow after the declaration", () => {
    const { campaign: _, ...noCampaign } = empty;
    expect(() => checkConfigurationHistory(withRuns(), history([noCampaign as ConfigurationFile, withRuns()], { [run(1)]: 5, [interruptionPath(ID, "run-2")]: 5 }))).not.toThrow();
  });

  it("refuse a declaration changed after a run (witness of the issue)", () => {
    for (const change of [{ model: "claude-opus-5-5" }, { effort: "medium" }, { annexModels: ["claude-haiku-5-5"] }, { access: { mode: "api-key" as const, offer: "Anthropic API" } }, { framing: "with-framing" }, { tool: "codex-cli" }]) {
      expect(() => checkConfigurationHistory(withRuns(change), history([empty, withRuns(change)], { [run(1)]: 5, [interruptionPath(ID, "run-2")]: 5 }))).toThrow(`The declaration of ${FILE} changes in c10, after`);
    }
  });

  it("refuse a run added by the commit that changes the declaration", () => {
    expect(() => checkConfigurationHistory(withRuns(), history([withRuns()], { [run(1)]: 0, [interruptionPath(ID, "run-2")]: 0 }))).toThrow("first version of");
    expect(() => checkConfigurationHistory(withRuns({ effort: "max" }), history([empty, withRuns({ effort: "max" })], { [run(1)]: 10, [interruptionPath(ID, "run-2")]: 10 }))).toThrow("after");
  });

  it("refuse a first version that already lists runs: a file moved or recreated starts a new history", () => {
    expect(() => checkConfigurationHistory(withRuns(), history([withRuns()], { [run(1)]: 5, [interruptionPath(ID, "run-2")]: 5 }))).toThrow(`The first version of ${FILE} lists runs`);
  });

  it("refuse a file that differs from its last commit, or that has none", () => {
    expect(() => checkConfigurationHistory(withRuns(), history([empty, withRuns()], { [run(1)]: 15, [interruptionPath(ID, "run-2")]: 15 }, { modified: true }))).toThrow(`${FILE} differs from its last commit`);
    expect(() => checkConfigurationHistory(withRuns(), history([], {}))).toThrow(`${FILE} has no commit`);
    expect(() => checkConfigurationHistory(withRuns({ model: "x" }), history([empty, withRuns()], { [run(1)]: 15, [interruptionPath(ID, "run-2")]: 15 }))).toThrow("is not the file at its last commit");
  });
});

describe("no run and no record leaves the history (A4)", () => {
  it("refuse a configuration whose history deletes a run or a record", () => {
    expect(() => checkConfigurationHistory(withRuns(), history([empty, withRuns()], { [run(1)]: 15, [interruptionPath(ID, "run-2")]: 15 }, { deleted: [`${run(3)}/candidate.json`] }))).toThrow(`deletes ${run(3)}/candidate.json`);
  });
});

describe("the Git reader of a configuration, on a throwaway repository", () => {
  const repo = mkdtempSync(join(tmpdir(), "migrabench-configuration-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=bench", "-c", "user.email=bench@example.invalid", ...args], { encoding: "utf8" }).trim();
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const commit = (message: string) => {
    git("add", "-A");
    git("commit", "--quiet", "-m", message);
    return git("rev-parse", "HEAD");
  };
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  git("init", "--quiet");
  write(FILE, JSON.stringify(empty));
  const declared = commit("declare");
  write(`${run(1)}/candidate.json`, "{}");
  write(`${run(1)}/provenance/agent-run.json`, agentRunText(ID, run(1)));
  write(`${run(1)}/provenance/session.jsonl`, TRIAL_JOURNAL);
  const added = commit("run 1");
  const folder = interruptionFolder(ID, { name: "run-2", stoppedAt: "2026-12-10T09:00:00Z" });
  for (const [name, text] of Object.entries(folder.files)) write(`${folder.path}/${name}`, text);
  const recorded = commit("interruption");
  // Une retouche du relevé d'agent-run après le commit du run ne se lit pas.
  write(`${run(1)}/provenance/agent-run.json`, agentRunText(ID, run(1), { stoppedAtCeiling: true }));
  write(FILE, JSON.stringify(withRuns()));
  const listed = commit("list");

  it("reads the versions, the commit that adds a run or a record, and the ancestry", () => {
    const found = configurationHistory(repo, FILE, withRuns());
    expect(found.versions.map(({ commit: hash }) => hash)).toEqual([declared, listed]);
    expect(found.modified).toBe(false);
    expect(found.deleted).toEqual([]);
    expect(found.addedIn(run(1))).toBe(added);
    expect(found.addedIn(interruptionPath(ID, "run-2"))).toBe(recorded);
    expect(found.isAncestor(declared, added)).toBe(true);
    expect(found.isAncestor(added, declared)).toBe(false);
    expect(checkConfigurationHistory(withRuns(), found)).toEqual({ declarationCommit: declared });
  });

  it("reads the provenance of a run and the files of a record at the commit that adds them", () => {
    const found = configurationTree(repo, withRuns());
    expect(found.candidateDirs).toEqual([run(1)]);
    expect(found.provenance(run(1))).toEqual({ agentRun: agentRunText(ID, run(1)), journal: TRIAL_JOURNAL });
    expect(found.interruptions).toEqual([folder]);
  });

  // Défaut trouvé à la revue de conception de #315 : les journaux d'accès de la
  // pile fournie d'un arrêt sont dans un sous-dossier de son relevé, écrits par
  // agent-run (runner/agent-run/run.ts). Journaux copiés du run de contrôle
  // cadré antigravity-cli-flash-lite-framed/20261229T144257Z (commit a32ab378).
  it("reads the files of a record that are in a subfolder, and no folder as a file", () => {
    const { path } = folder;
    const logs = Object.fromEntries(["provided-stack/application.log", "provided-stack/archive.log"].map((name) => [name, readFileSync(join(ROOT, "fixtures/control-runs/antigravity-cli-flash-lite-framed/20261229T144257Z/provenance", name), "utf8")]));
    const framed = path.replace("run-2", "run-4");
    write(`${framed}/interruption.json`, "{}");
    for (const [name, text] of Object.entries(logs)) write(`${framed}/${name}`, text);
    commit("interruption of a framed run");
    const found = configurationTree(repo, withRuns()).interruptions.find((record) => record.path === framed);
    expect(found).toEqual({ path: framed, files: { "interruption.json": "{}", ...logs } });
  });

  it("sees a deleted run, and a file modified since its last commit", () => {
    rmSync(join(repo, run(1)), { recursive: true });
    commit("delete run 1");
    write(FILE, JSON.stringify(withRuns({ effort: "max" })));
    const found = configurationHistory(repo, FILE, withRuns());
    expect(found.deleted).toEqual([`${run(1)}/candidate.json`, `${run(1)}/provenance/agent-run.json`, `${run(1)}/provenance/session.jsonl`]);
    expect(found.modified).toBe(true);
  });
});
