// Le kit de la campagne AS-IS au gel des critères (#237) : `prompts/as-is/
// campaign.json`, les configurations de `results/configurations/` et la
// déclaration. Le plafond et N sont recalculés ici depuis les fichiers
// versionnés des runs de contrôle, par les règles de la revue de conception
// de #237 (G2, G3, G4, validées par Karim le 05/12 ; G9 et G10 le 07/12).
//
// Étape 7 (revue de conception de #310, point 12) : les configurations
// cadrées rejoignent results/configurations/. Les contrôles de la campagne
// AS-IS portent sur ses configurations, celles sans cadrage, et restent
// aussi stricts ; les cadrées sont exactement les deux de la déclaration,
// avec la déclaration de leur outil sans cadrage et un `framingKit`.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ConfigurationFile } from "../../score/configuration.ts";
import { checkKitCampaign, KIT_CAMPAIGN_PATH } from "../../score/kit-campaign.ts";

const read = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const kit = checkKitCampaign(read<unknown>(KIT_CAMPAIGN_PATH), KIT_CAMPAIGN_PATH);
const all = readdirSync("results/configurations").map((name) => read<ConfigurationFile>(`results/configurations/${name}`));
const configurations = all.filter((file) => file.framing === "without-framing");
const framed = all.filter((file) => file.framing !== "without-framing");
const byTool = (tool: string) => configurations.find((file) => file.tool === tool)!;

// Runs de contrôle derrière la passerelle, sur le kit prompts/as-is (G1).
const CONTROL = "fixtures/control-runs";
const CLAUDE = `${CONTROL}/claude-code-as-is/20261205T153702Z/provenance`;
const FLASH_LITE = `${CONTROL}/antigravity-cli-flash-lite-as-is/20261206T220439Z/provenance`;
const HYDROGEN = `${CONTROL}/antigravity-cli-as-is/20261205T155029Z/provenance`;
interface Record {
  durationMs: number;
  stoppedAtCeiling: boolean;
  stoppedBy?: string;
  outcome: { kind: string };
  kit: ConfigurationFile["kit"];
}
const record = (dir: string) => read<Record>(`${dir}/agent-run.json`);

// Règle du plafond (spec, « Plafond de durée ») : max(10 × 332 462 ms,
// 3 × la plus longue durée des runs de contrôle), arrondi aux 5 minutes du
// dessus.
const FIVE_MINUTES = 300_000;
const ceiling = (durations: number[]) => FIVE_MINUTES * Math.ceil(Math.max(10 * 332_462, 3 * Math.max(...durations)) / FIVE_MINUTES);

// Quota quotidien de Gemini 3.5 Flash Lite sur le projet de la campagne :
// 500 requêtes, relevé de Karim dans AI Studio le 05/12 (ADR 0013).
const FLASH_LITE_RPD = 500;
// G3 : heures par jour où le Mac peut faire tourner un run (Karim, 05/12).
const H = 12;
const DAYS = 7;

describe("the ceiling of the campaign (G2 of the review of #237)", () => {
  it("is computed on the control runs finished by the agent on the as-is kit, the run cut by a usage limit left out", () => {
    const counted = [record(CLAUDE), record(FLASH_LITE)];
    for (const run of counted) {
      expect(run).toMatchObject({ outcome: { kind: "run" }, stoppedAtCeiling: false });
      expect(run.stoppedBy).toBeUndefined();
    }
    expect(record(HYDROGEN)).toMatchObject({ stoppedBy: "usage-limit" });
    expect(counted.map((run) => run.durationMs)).toEqual([624_630, 379_275]);
    expect(kit.ceilingMs).toBe(ceiling(counted.map((run) => run.durationMs)));
    expect(kit.ceilingMs).toBe(3_600_000);
  });
});

describe("N of the campaign (G3, G9, G10 of the review of #237)", () => {
  it("is 5: each tool fits its quota five times, and the runs in series fit in 7 days of H hours", () => {
    // Claude Code : les rate_limit_event du journal (G9), une borne basse.
    const windows = readFileSync(`${CLAUDE}/session.jsonl`, "utf8")
      .split("\n")
      .filter((line) => line.includes('"type":"rate_limit_event"'))
      .map((line) => (JSON.parse(line) as { rate_limit_info: { unifiedWindows: { five_hour: { utilization: number }; seven_day: { utilization: number } } } }).rate_limit_info.unifiedWindows);
    const share = (key: "five_hour" | "seven_day") => windows.at(-1)![key].utilization - windows[0]![key].utilization;
    expect([windows[0]!.five_hour.utilization, windows.at(-1)!.five_hour.utilization]).toEqual([0, 0.14]);
    expect([windows[0]!.seven_day.utilization, windows.at(-1)!.seven_day.utilization]).toEqual([0.67, 0.68]);
    expect(share("five_hour")).toBeLessThanOrEqual(1);
    expect(5 * share("seven_day")).toBeLessThanOrEqual(1);

    // Antigravity CLI : c, toutes les requêtes relayées, 429 compris (G10).
    const requests = readFileSync(`${FLASH_LITE}/gateway.jsonl`, "utf8").split("\n").filter((line) => line.includes('"kind":"request"')).length;
    expect(requests).toBe(52);
    expect(Math.ceil(5 / Math.floor(FLASH_LITE_RPD / requests))).toBeLessThanOrEqual(DAYS);

    // En série : le verrou du banc ne laisse tourner qu'un run à la fois.
    expect(5 * (record(CLAUDE).durationMs + record(FLASH_LITE).durationMs)).toBeLessThanOrEqual(DAYS * H * 3_600_000);
    expect(kit.n).toBe(5);
  });
});

// Ce qu'une configuration de la campagne déclare au gel (#275) : tous ses
// champs sauf les listes qu'agent-run fait grandir pendant la phase C et le
// fichier de campagne ajouté en phase D. La déclaration est comparée en
// entier ; des listes, on ne vérifie que la forme, sans lire aucun run.
const digest = (name: string) => `sha256:${createHash("sha256").update(readFileSync(`prompts/as-is/${name}`)).digest("hex")}`;
const KIT = { prompt: digest("prompt.md"), brief: digest("brief.md"), copyDigest: record(CLAUDE).kit.copyDigest };
const DECLARATIONS: { [id: string]: Omit<ConfigurationFile, "runs" | "substituted" | "interruptions" | "campaign"> } = {
  "claude-code-without-framing": {
    format: "configuration/2",
    id: "claude-code-without-framing",
    tool: "claude-code",
    framing: "without-framing",
    directory: "candidates/claude-code-without-framing",
    model: "claude-sonnet-5-5",
    annexModels: [],
    effort: "high",
    access: { mode: "subscription", offer: "Claude Pro" },
    kit: KIT,
  },
  "antigravity-cli-without-framing": {
    format: "configuration/2",
    id: "antigravity-cli-without-framing",
    tool: "antigravity-cli",
    framing: "without-framing",
    directory: "candidates/antigravity-cli-without-framing",
    model: "gemini-3.5-flash-lite",
    apiModel: "gemini-3.5-flash-lite",
    customModel: true,
    annexModels: [],
    effort: "high",
    access: { mode: "api-key", offer: "Clé d'API Gemini, offre gratuite d'AI Studio, projet sans facturation (une entreprise : même mode, clé payante)" },
    kit: KIT,
  },
};

function expectCampaignConfiguration(file: ConfigurationFile): void {
  const { runs, substituted, interruptions, campaign: _, ...declaration } = file;
  expect(declaration).toEqual(DECLARATIONS[file.id]);
  for (const list of [runs, substituted, interruptions]) expect(Array.isArray(list)).toBe(true);
}

describe("the check of a configuration of the campaign (#275)", () => {
  const frozen = byTool("claude-code");
  const base: ConfigurationFile = { ...frozen, runs: [], substituted: [], interruptions: [] };

  it("passes a configuration whose lists grew with runs of phase C", () => {
    expect(() => expectCampaignConfiguration({ ...base, runs: [`${base.directory}/run-01`] })).not.toThrow();
    expect(() => expectCampaignConfiguration({ ...base, substituted: [`${base.directory}/run-02`], interruptions: [`results/interruptions/${base.id}/run-03`] })).not.toThrow();
  });

  it("refuses a configuration whose declaration changed", () => {
    const changes: Partial<ConfigurationFile>[] = [
      { model: "claude-opus-5-5" },
      { effort: "medium" },
      { framing: "with-framing" },
      { directory: "candidates/other" },
      { tool: "codex-cli" },
      { annexModels: ["claude-haiku-5-5"] },
      { access: { mode: "api-key", offer: "Anthropic API" } },
      { kit: { ...base.kit, prompt: `sha256:${"0".repeat(64)}` } },
      { offCampaign: true },
      { customModel: true },
      { servedModels: ["claude-sonnet-5-5-20261101"] },
      { id: "codex-cli-without-framing" },
    ];
    for (const change of changes) expect(() => expectCampaignConfiguration({ ...base, ...change }), JSON.stringify(change)).toThrow();
  });

  it("refuses lists that are not lists", () => {
    for (const field of ["runs", "substituted", "interruptions"] as const) {
      expect(() => expectCampaignConfiguration({ ...base, [field]: undefined } as unknown as ConfigurationFile), field).toThrow();
    }
  });
});

describe("the configurations of the campaign", () => {
  it("are those of the two measured tools, Codex being plugged without a run (ADR 0014)", () => {
    expect(configurations.map((file) => file.id).toSorted()).toEqual(["antigravity-cli-without-framing", "claude-code-without-framing"]);
    for (const file of configurations) expectCampaignConfiguration(file);
  });

  it("declare the model and the access of their control run, on the kit it ran on", () => {
    expect(byTool("claude-code")).toMatchObject({ model: "claude-sonnet-5-5", annexModels: [], access: { mode: "subscription", offer: "Claude Pro" } });
    expect(byTool("antigravity-cli")).toMatchObject({ model: "gemini-3.5-flash-lite", apiModel: "gemini-3.5-flash-lite", customModel: true, annexModels: [], access: { mode: "api-key" } });
    expect(byTool("antigravity-cli").servedModels).toBeUndefined();
    for (const file of configurations) {
      expect(file.kit).toEqual({ prompt: digest("prompt.md"), brief: digest("brief.md"), copyDigest: record(CLAUDE).kit.copyDigest });
      expect(file.kit).toEqual(record(FLASH_LITE).kit);
    }
  });
});

describe("the order of phase D (G4 of the review of #237)", () => {
  it("turns the head tool from one round to the next, the references cutting the candidates into gaps of 3, 3, 2 and 2", () => {
    const names = { "claude-code-without-framing": "C", "antigravity-cli-without-framing": "A" } as const;
    const order = kit.phaseD.map((entry) => ("reference" in entry ? "R" : `${names[entry.configuration as keyof typeof names]}${entry.rank}`)).join(" ");
    expect(order).toBe("R C1 A1 A2 R C2 C3 A3 R A4 C4 R C5 A5 R");
    expect(new Set(kit.phaseD.flatMap((entry) => ("configuration" in entry ? [entry.configuration] : [])))).toEqual(new Set(configurations.map((file) => file.id)));
  });
});

describe("the declaration (ADR 0012, ADR 0013)", () => {
  it("names in its tool pair the configuration with framing of the Google tool measured", () => {
    const declaration = read<{ pairs: { framing: string[]; tool: string[] } }>("score/hypothesis.json");
    expect(declaration.pairs.tool).toEqual(["claude-code-with-framing", `${byTool("antigravity-cli").tool}-with-framing`]);
    expect(declaration.pairs.framing).toEqual(["claude-code-without-framing", "claude-code-with-framing"]);
  });
});

// Une configuration cadrée (#310, point 12) : la déclaration de son outil sans
// cadrage, sauf l'identifiant, le cadrage et le répertoire, plus le kit de
// cadrage ; ni campagne avant la phase D, ni autre champ.
const FRAMED_IDS = ["claude-code-with-framing", "antigravity-cli-with-framing"];
function expectFramedConfiguration(file: ConfigurationFile): void {
  const { runs, substituted, interruptions, campaign: _, framingKit, ...declaration } = file;
  expect(FRAMED_IDS).toContain(file.id);
  const tool = file.id.replace(/-with-framing$/, "");
  expect(declaration).toEqual({ ...DECLARATIONS[`${tool}-without-framing`], id: file.id, framing: "with-framing", directory: `candidates/${file.id}` });
  expect(framingKit).toMatchObject({ notice: expect.stringMatching(/^sha256:[0-9a-f]{64}$/), providedStack: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) });
  expect(Object.values(framingKit!.skills)).toHaveLength(2);
  for (const list of [runs, substituted, interruptions]) expect(Array.isArray(list)).toBe(true);
}

describe("the framed configurations (#310, point 12)", () => {
  const kitOfFraming = { skills: { "struts-inventory": `sha256:${"1".repeat(64)}`, "screen-migration": `sha256:${"2".repeat(64)}` }, notice: `sha256:${"3".repeat(64)}`, providedStack: `sha256:${"4".repeat(64)}` };
  const { campaign: _, ...plain } = byTool("claude-code");
  const example: ConfigurationFile = { ...plain, id: "claude-code-with-framing", framing: "with-framing", directory: "candidates/claude-code-with-framing", framingKit: kitOfFraming, runs: [], substituted: [], interruptions: [] };

  it("are the two of the declaration at most, each with the declaration of its tool and a framing kit", () => {
    expect(framed.map((file) => file.id).filter((id) => !FRAMED_IDS.includes(id))).toEqual([]);
    for (const file of framed) expectFramedConfiguration(file);
    expect(() => expectFramedConfiguration(example)).not.toThrow();
  });

  it("refuse a framed configuration whose declaration differs from its tool without framing, or without a framing kit (witnesses)", () => {
    const { framingKit: _kit, ...withoutKit } = example;
    for (const change of [{ model: "claude-opus-5-5" }, { effort: "medium" }, { kit: { ...example.kit, brief: `sha256:${"0".repeat(64)}` } }, { id: "codex-cli-with-framing" }, { directory: "candidates/other" }]) {
      expect(() => expectFramedConfiguration({ ...example, ...change }), JSON.stringify(change)).toThrow();
    }
    expect(() => expectFramedConfiguration(withoutKit)).toThrow();
  });

  it("leave the checks of the AS-IS configurations as strict: a framed configuration is not one of them (witness)", () => {
    expect(() => expectCampaignConfiguration(example)).toThrow();
  });
});
