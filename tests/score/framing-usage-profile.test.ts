// L'usage du cadrage dans une configuration et dans son profil (#315 ; revue
// de conception, points 6 et 11) : un relevé par lancement, absent sans
// cadrage, sans effet sur N, les indicateurs et le verdict.
//
// Fixtures : le vrai relevé et les vrais journaux du run de contrôle cadré
// fixtures/control-runs/claude-code-framed/20261229T141916Z (commit 81d26e98).
// Champs changés : `configuration`, `run`, et `kit` et `framingKit` quand la
// configuration de test déclare les siens. Les mesures sont celles de
// tests/score/framing-configuration.test.ts (campagne 20261203-25755f0).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { VersionedMeasure } from "../../score/campaign-file.ts";
import { checkConfiguration, type Configuration, type ConfigurationTree, framingKitOf, INTERRUPTION_FILE, measuredPath, type Provenance } from "../../score/configuration.ts";
import { configurationTree, framingFiles } from "../../score/configuration-git.ts";
import type { FramingUsage } from "../../score/framing-usage.ts";
import { hypothesisVerdict } from "../../score/hypothesis.ts";
import { toolProfile } from "../../score/tool-profile.ts";
import { ROOT } from "../../shared/root.ts";
import { fixtureBase, replayAsIs } from "../verdict/expected.ts";
import { runFixture, VERDICT_FIXTURES } from "../verdict/verdict-fixtures.ts";
import { configurationFile, interruptionFolder, KIT } from "./agent-records.ts";
import { asRun, CAMPAIGN_25755F0, campaign25755f0, type Input, MIGRATED, versionedMeasures } from "./score-variants.ts";

const REAL = "fixtures/control-runs/claude-code-framed/20261229T141916Z/provenance";
const read = (file: string) => readFileSync(join(ROOT, REAL, file), "utf8");
const campaign = campaign25755f0();
const ID = "claude-code-with-framing";
const DIRECTORY = `candidates/${ID}`;
const run = (n: number) => `${DIRECTORY}/run-${n}`;
const measured = (n: number): VersionedMeasure => {
  const input = asRun(campaign.references[n % 5] as Input, measuredPath(run(n)), `20261204T00000${n}Z-25755f0-candidates-${ID}-run-${n}`, MIGRATED);
  return { path: `results/counted/${input.measure.measureId}`, input };
};
const framing = framingFiles(ROOT);
const framingKit = framingKitOf(framing);
const skillTexts = Object.fromEntries(Object.keys(framing.skills).map((name) => [name, readFileSync(join(ROOT, `prompts/framing/skills/${name}/SKILL.md`), "utf8")]));
type Json = Record<string, any>;
const RECORD = JSON.parse(read("agent-run.json")) as Json;
const LOGS = { "provided-stack/application.log": read("provided-stack/application.log"), "provided-stack/archive.log": read("provided-stack/archive.log") };
const provenance = (n: number, change: (record: Json) => void = () => {}, texts: Partial<Provenance> = {}): Provenance => {
  const record = structuredClone({ ...RECORD, configuration: ID, run: `run-${n}`, kit: KIT, framingKit });
  change(record);
  return { agentRun: JSON.stringify(record), journal: read("session.jsonl"), gateway: read("gateway.jsonl"), stackLogs: LOGS, ...texts };
};
const configured = (runs: Provenance[], interruptions: ConfigurationTree["interruptions"] = [], tree: Partial<ConfigurationTree> = {}): Configuration => {
  const paths = runs.map((_, index) => run(index + 1));
  const file = configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: paths, interruptions: interruptions.map(({ path }) => path) }, { framing: "with-framing", framingKit });
  return checkConfiguration(file, { path: CAMPAIGN_25755F0, campaign }, [...versionedMeasures(), ...paths.map((_, index) => measured(index + 1))], {
    candidateDirs: paths,
    provenance: (candidate) => runs[paths.indexOf(candidate)] as Provenance,
    interruptions,
    framing,
    skillTexts,
    ...tree,
  });
};
const USED: FramingUsage = {
  skills: { loaded: [], partial: ["migration-ecran"], notLoaded: ["inventaire-struts"], notMeasured: [] },
  stack: { state: "yes" },
  stackLost: { state: "no" },
  memory: { state: "none" },
};

describe("the usage of the framing of a framed configuration", () => {
  it("is in the head of its profile, run by run", () => {
    expect(toolProfile(configured([provenance(1), provenance(2)])).header?.framingUsage).toEqual([
      { record: measured(1).input.measure.measureId, launch: "run", ...USED },
      { record: measured(2).input.measure.measureId, launch: "run", ...USED },
    ]);
  });

  it("is not measured, never no nor 0, without the facts it is read from", () => {
    const bare = provenance(1, (record) => delete record["providedStack"]);
    delete bare.stackLogs;
    const [usage] = toolProfile(configured([bare], [], { skillTexts: {} })).header?.framingUsage ?? [];
    expect(usage?.skills.notMeasured.map(({ skill }) => skill)).toEqual(["inventaire-struts", "migration-ecran"]);
    expect([usage?.stack.state, usage?.stackLost.state, usage?.memory.state]).toEqual(["unmeasured", "unmeasured", "unmeasured"]);
  });

  it("is not measured for a log cited and missing; a log with another digest is refused", () => {
    const silent = LOGS["provided-stack/application.log"].split("\n").filter((line) => line.includes("sonde-de-la-pile")).join("\n");
    const changed = { ...LOGS, "provided-stack/application.log": silent };
    expect(() => configured([provenance(1, undefined, { stackLogs: changed })])).toThrow(`${run(1)}/provenance/agent-run.json cites provided-stack/application.log with digest`);
    expect(toolProfile(configured([provenance(1, undefined, { stackLogs: { "provided-stack/archive.log": LOGS["provided-stack/archive.log"] } })])).header?.framingUsage?.[0]?.stack).toEqual({ state: "yes" });
    expect(toolProfile(configured([provenance(1, undefined, { stackLogs: {} })])).header?.framingUsage?.[0]?.stack).toEqual({ state: "unmeasured", reason: "no log application.log" });
  });

  it("tells a lost stack and a stop for memory, and keeps the run in N", () => {
    const stopped = provenance(1, (record) => {
      record["providedStack"].lost = true;
      record["providedStack"].detail = "application is gone";
      Object.assign(record["providedStack"].memory, { oom: true, vmOomKills: 1, containerOoms: ["application"] });
    });
    const profile = toolProfile(configured([stopped, provenance(2)]));
    expect(profile.header?.framingUsage?.[0]).toMatchObject({ stackLost: { state: "yes", detail: "application is gone" }, memory: { state: "oom", vmOomKills: 1, containers: ["application"] } });
    expect(profile.runs).toHaveLength(2);
  });

  it("has the stops too: the one launched again, out of N, then the counted one", () => {
    const { providedStack } = RECORD;
    const stop = (name: string, stoppedAt: string) => {
      const folder = interruptionFolder(ID, { name, stoppedAt, journal: read("session.jsonl"), gateway: read("gateway.jsonl"), overrides: { framingKit, startedAt: RECORD["startedAt"], providedStack } as object });
      return { path: folder.path, files: { ...folder.files, ...LOGS } as Record<string, string> };
    };
    const stops = [stop("run-8", "2026-12-29T14:39:00.000Z"), stop("run-9", "2026-12-29T14:39:01.000Z")];
    const usage = toolProfile(configured([provenance(1)], stops)).header?.framingUsage;
    expect(usage?.map(({ record, launch }) => [record, launch])).toEqual([
      [measured(1).input.measure.measureId, "run"],
      [stops[0]?.path, "relaunched"],
      [stops[1]?.path, "counted"],
    ]);
    expect(usage?.[2]).toMatchObject(USED);
    expect(JSON.parse(stops[0]?.files[INTERRUPTION_FILE] ?? "{}")).toHaveProperty("providedStack");
  });

  it("refuses the text of a skill that is not the declared one", () => {
    expect(() => configured([provenance(1)], [], { skillTexts: { ...skillTexts, "migration-ecran": "autre" } })).toThrow(`Configuration ${ID}: the text of skill migration-ecran is not the versioned one`);
  });
});

describe("the usage of the framing and the verdict", () => {
  const replay = replayAsIs(ROOT);

  it("is absent from the profile of a configuration without framing, never empty", () => {
    for (const profile of replay.profiles) expect(profile.header).not.toHaveProperty("framingUsage");
  });

  // Un run qui ignore le cadrage reste dans N : les mêmes runs, avec un usage
  // nul puis complet, donnent les mêmes profils hors de ce relevé.
  it("changes no indicator, no N and no outcome", () => {
    const ignored: FramingUsage = { skills: { loaded: [], partial: [], notLoaded: ["a", "b"], notMeasured: [] }, stack: { state: "no" }, stackLost: { state: "yes", detail: "gone" }, memory: { state: "oom", vmOomKills: 1, containers: ["agent"] } };
    const full: FramingUsage = { skills: { loaded: ["a", "b"], partial: [], notLoaded: [], notMeasured: [] }, stack: { state: "yes" }, stackLost: { state: "no" }, memory: { state: "none" } };
    const fixture = VERDICT_FIXTURES.find(({ name }) => name === "supported")!;
    const withUsage = (usage: FramingUsage | undefined) =>
      runFixture(fixture, fixtureBase(replay), {
        hypothesisVerdict,
        toolProfile: (configuration) => {
          if (configuration.file.framing !== "with-framing" || usage === undefined) return toolProfile(configuration);
          const { header, ...profile } = toolProfile({ ...configuration, runs: configuration.runs.map((entry) => ({ ...entry, agent: { ...entry.agent!, framingUsage: usage } })) });
          const { framingUsage, ...rest } = header!;
          expect(framingUsage).toHaveLength(5);
          return { ...profile, header: rest } as ReturnType<typeof toolProfile>;
        },
      });
    expect(withUsage(ignored)).toEqual(withUsage(undefined));
    expect(withUsage(full)).toEqual(withUsage(undefined));
  });
});

describe("the Git reader of a framed run", () => {
  it("gives the versioned text of the two skills, and nothing of the framing to a configuration without framing", () => {
    const framed = configurationFile(ID, "fixtures/control-runs/claude-code-framed", CAMPAIGN_25755F0, {}, { framing: "with-framing", framingKit });
    const tree = configurationTree(ROOT, framed);
    expect(tree.skillTexts).toEqual(skillTexts);
    expect(tree.provenance("fixtures/control-runs/claude-code-framed/20261229T141916Z").stackLogs).toEqual(LOGS);
    const plain = configurationTree(ROOT, { ...framed, framing: "without-framing" });
    expect(plain).not.toHaveProperty("skillTexts");
    expect(plain.provenance("fixtures/control-runs/claude-code-framed/20261229T141916Z")).not.toHaveProperty("stackLogs");
  });
});
