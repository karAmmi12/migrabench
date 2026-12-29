// Le relevé des conditions d'un lancement cadré, relu et recalculé par le
// score (spec 07, « Le contrôle des conditions » ; revue de conception de
// #310, points 7 et 8, validée par Karim le 16/12).
//
// Fixtures, calculées depuis de vrais fichiers, jamais tapées :
// - valeurs attendues : provenance/agent-run.json et gateway.jsonl des cinq
//   runs de candidates/claude-code-without-framing/ et
//   candidates/antigravity-cli-without-framing/, versionnés le 09 et le 10/12 ;
// - lancement cadré : une copie du relevé de run-01 du même outil, où
//   changent `configuration`, `framingKit` (ajouté), `docker.ncpu` (ajouté,
//   14 au relevé du 14/12, spec 07) et `conditions` (ajouté) ; la passerelle de
//   la sonde est le vrai gateway.jsonl de run-02 ;
// - le relevé `conditions/1` est écrit par le test à partir de ces valeurs :
//   aucun vrai relevé n'existe avant S3 (#312). Le premier vrai relevé, celui
//   du premier run de contrôle cadré, s'ajoute en fixture en S5 (#314).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type ConditionName, type ConditionsCampaign, type ConditionsReading, CONDITION_NAMES, CONDITIONS_FORMAT, checkCampaignConditions, expectedConditions, type FramedLaunch, readingCategory, refusedRequests, refusedServedConditions, servedConditions } from "../../score/conditions.ts";
import { checkKitCampaign, KIT_CAMPAIGN_PATH, type KitCampaign } from "../../score/kit-campaign.ts";
import { cited, sha256 } from "../../shared/digest.ts";

const read = (path: string) => readFileSync(path, "utf8");
const AS_IS_KIT = checkKitCampaign(JSON.parse(read(KIT_CAMPAIGN_PATH)), KIT_CAMPAIGN_PATH);
const KIT: KitCampaign = { ...AS_IS_KIT, format: "kit-campaign/2", dockerVm: { ...AS_IS_KIT.dockerVm, ncpu: 14 } };
const runs = (tool: string) =>
  [1, 2, 3, 4, 5].map((n) => {
    const path = `candidates/${tool}-without-framing/run-0${n}`;
    return { path, record: read(`${path}/provenance/agent-run.json`), gateway: read(`${path}/provenance/gateway.jsonl`) };
  });
const CLAUDE = runs("claude-code");
const ANTIGRAVITY = runs("antigravity-cli");
const FRAMED_ID = "claude-code-with-framing";
const FRAMING_KIT = { skills: { a: cited(sha256("a")), b: cited(sha256("b")) }, notice: cited(sha256("n")), providedStack: cited(sha256("p")) };
const PROBE = CLAUDE[1]!.gateway;
// Une sonde refusée par le quota : la ligne 1 d'un vrai journal de Claude
// Code et une vraie réponse 429, tirée du journal d'Antigravity
// candidates/antigravity-cli-without-framing/run-03/provenance/gateway.jsonl.
const PROBE_429 = [PROBE.split("\n")[0], read("candidates/antigravity-cli-without-framing/run-03/provenance/gateway.jsonl").split("\n").find((line) => line.includes('"status":429'))].join("\n") + "\n";

type Reading = { format: string; configuration: string; launch: string; checkedAt: string; outcome: string; conditions: { name: string; expected: unknown; found?: unknown; attempts: { at: string; result: string }[] }[]; probe?: { gateway: { file: string; digest: string } } };

const asReading = (value: Reading) => value as unknown as ConditionsReading;

// Le relevé qu'agent-run écrirait : chaque condition attendue, trouvée.
function reading(expected = expectedConditions(CLAUDE, KIT), edit: (value: Reading) => void = () => {}, probe = PROBE): Reading {
  const value: Reading = {
    format: CONDITIONS_FORMAT,
    configuration: FRAMED_ID,
    launch: "run-01",
    checkedAt: "2026-12-20T10:00:00.000Z",
    outcome: "conforming",
    conditions: CONDITION_NAMES.map((name) => ({ name, expected: expected[name], found: expected[name], attempts: [{ at: "2026-12-20T10:00:00.000Z", result: "read" }] })),
    probe: { gateway: { file: "probe-gateway.jsonl", digest: cited(sha256(probe)) } },
  };
  edit(value);
  return value;
}
const found = (value: Reading, name: ConditionName, set: unknown) => {
  value.conditions.find((entry) => entry.name === name)!.found = set;
};

function framedRecord(conditionsText: string, edit: (record: Record<string, any>) => void = () => {}): string {
  const record = JSON.parse(CLAUDE[0]!.record) as Record<string, any>;
  record["configuration"] = FRAMED_ID;
  record["framingKit"] = FRAMING_KIT;
  record["docker"] = { ...record["docker"], ncpu: 14 };
  record["conditions"] = { file: "conditions.json", digest: cited(sha256(conditionsText)) };
  edit(record);
  return JSON.stringify(record);
}

function launch(value: Reading = reading(), { probe = PROBE, edit }: { probe?: string; edit?: (record: Record<string, any>) => void } = {}): FramedLaunch {
  const text = JSON.stringify(value);
  return { path: "candidates/claude-code-with-framing/run-01", kind: "run", record: framedRecord(text, edit), gateway: CLAUDE[0]!.gateway, conditions: text, probeGateway: probe };
}

function campaign(edit: (value: ConditionsCampaign) => void = () => {}): ConditionsCampaign {
  const value: ConditionsCampaign = {
    kit: KIT,
    framed: [{ id: FRAMED_ID, tool: "claude-code", launches: [launch()], substituted: [] }],
    plain: [{ id: "claude-code-without-framing", tool: "claude-code", runs: CLAUDE }],
    refused: [],
    listed: [],
    secondFreeze: "c040",
    isAncestor: (a, b) => Number(a.slice(1)) <= Number(b.slice(1)),
    deleted: [],
  };
  edit(value);
  return value;
}

describe("the expected conditions of a tool", () => {
  it("are read in the five runs without framing, identical among them", () => {
    const claude = expectedConditions(CLAUDE, KIT);
    expect(claude.toolVersion).toBe("2.1.332 (Claude Code)");
    expect(claude.image).toEqual({ id: "sha256:408a992a2c86e95b0f39f154910439ee08aec59afc118e856c66b4d0bef4f327", dockerfileDigest: "sha256:cb183640f68cfca4b1a47b1d27193a60ede71fef72c7d69f0419fae121a452ec" });
    expect(claude.ceilingMs).toBe(3_600_000);
    expect(claude.container).toEqual({ memoryBytes: 6162665472, pidsLimit: 4096 });
    expect(claude.dockerVm).toEqual({ memoryBytes: 8216887296, ncpu: 14 });
    expect(claude.dockerDesktop).toBe("Docker Desktop 4.55.0 (213807)");
    expect(claude.servedModels).toEqual(["claude-sonnet-5-5"]);
    expect(claude.serviceTiers).toEqual(["standard"]);
    expect((claude.gatewayRules as { relay: { name: string } }).relay.name).toBe("claude-sonnet-5-5");
    const antigravity = expectedConditions(ANTIGRAVITY, KIT);
    expect(antigravity.toolVersion).toBe("1.5.24");
    // Les réponses 429 et 503 ne portent pas de modèle servi.
    expect(antigravity.servedModels).toEqual(["gemini-3.5-flash-lite"]);
    expect(antigravity.serviceTiers).toEqual(["standard"]);
  });

  it("refuse five runs that do not agree on a condition (witness)", () => {
    const record = JSON.parse(CLAUDE[4]!.record) as Record<string, any>;
    record["toolVersion"] = "2.1.333 (Claude Code)";
    expect(() => expectedConditions([...CLAUDE.slice(0, 4), { ...CLAUDE[4]!, record: JSON.stringify(record) }], KIT)).toThrow("The runs without framing do not agree on toolVersion");
  });

  it("refuse a run without its record (witness, review of #310)", () => {
    const { record: _, ...rest } = CLAUDE[0]!;
    expect(() => expectedConditions([rest, ...CLAUDE.slice(1)], KIT)).toThrow(`${CLAUDE[0]!.path}/provenance/agent-run.json is missing: the run gives no expected conditions`);
  });

  it("refuse a run whose record lacks a condition", () => {
    const record = JSON.parse(CLAUDE[4]!.record) as Record<string, any>;
    delete record["image"];
    expect(() => expectedConditions([...CLAUDE.slice(0, 4), { ...CLAUDE[4]!, record: JSON.stringify(record) }], KIT)).toThrow(`${CLAUDE[4]!.path}/provenance/agent-run.json gives no image`);
  });
});

describe("the served model and service tier", () => {
  it("are read on the requests answered 200", () => {
    expect(servedConditions(PROBE)).toEqual({ servedModels: ["claude-sonnet-5-5"], serviceTiers: ["standard"] });
  });

  it("refuse an answer 200 without served model next to a served model: a deviation could hide (witness, Gemini review of #333)", () => {
    const answered = PROBE.split("\n").filter((line) => line.includes('"status":200'));
    const blind = answered[0]!.replace('"served":"claude-sonnet-5-5",', "");
    expect(blind).not.toContain('"served"');
    expect(() => servedConditions(`${PROBE}${blind}\n`)).toThrow("The gateway answers 200 without served model, next to claude-sonnet-5-5: a different model could hide");
  });

  it("are missing when no request was answered: a 429, a 401, nothing", () => {
    expect(servedConditions('{"kind":"started","rules":{}}\n{"kind":"request","status":429}\n')).toEqual({});
    expect(servedConditions("")).toEqual({});
  });
});

describe("a framed launch", () => {
  it("is accepted with a conforming reading whose values the score finds again", () => {
    expect(() => checkCampaignConditions(campaign())).not.toThrow();
  });

  it("is refused without a reading of its conditions (witness)", () => {
    const { conditions: _, ...without } = launch();
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [without])))).toThrow("candidates/claude-code-with-framing/run-01 has no reading of its conditions");
    const noRef = launch(reading(), { edit: (record) => delete record["conditions"] });
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [noRef])))).toThrow("candidates/claude-code-with-framing/run-01 has no reading of its conditions");
  });

  it("refuses a reading that says conforming while a found value differs, one condition at a time (witnesses)", () => {
    const expected = expectedConditions(CLAUDE, KIT);
    const different: Record<ConditionName, unknown> = {
      toolVersion: "2.1.333 (Claude Code)",
      image: { ...(expected.image as object), id: `sha256:${"0".repeat(64)}` },
      kit: { ...(expected.kit as object), prompt: `sha256:${"0".repeat(64)}` },
      model: "claude-opus-5-5",
      effort: "medium",
      access: { mode: "api-key", offer: "x" },
      ceilingMs: 1_800_000,
      gatewayRules: { connect: [] },
      container: { memoryBytes: 1, pidsLimit: 4096 },
      dockerVm: { memoryBytes: 8216887296, ncpu: 12 },
      dockerDesktop: "Docker Desktop 4.56.0 (214000)",
      servedModels: ["claude-haiku-5-5"],
      serviceTiers: ["priority"],
    };
    for (const name of CONDITION_NAMES) {
      const value = reading(expected, (entry) => found(entry, name, different[name]));
      expect(() => checkCampaignConditions(campaign((c) => (c.framed[0]!.launches = [launch(value)]))), name).toThrow(`candidates/claude-code-with-framing/run-01: the reading of its conditions says conforming, and ${name}`);
    }
  });

  it("refuses a reading whose found values are not those of the run, or of the probe (witnesses)", () => {
    const tool = launch(reading(), { edit: (record) => (record["toolVersion"] = "2.1.333 (Claude Code)") });
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [tool])))).toThrow("candidates/claude-code-with-framing/run-01: the reading gives toolVersion");
    const ncpu = launch(reading(), { edit: (record) => (record["docker"]["ncpu"] = 12) });
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [ncpu])))).toThrow("the reading gives dockerVm");
    const desktop = launch(reading(), { edit: (record) => (record["docker"]["desktop"] = "Docker Desktop 4.56.0 (214000)") });
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [desktop])))).toThrow("the reading gives dockerDesktop");
    // La sonde a servi un autre modèle que celui que dit le relevé.
    const probe = PROBE.replaceAll('"served":"claude-sonnet-5-5"', '"served":"claude-haiku-5-5"');
    const served = launch(reading(expectedConditions(CLAUDE, KIT), () => {}, probe), { probe });
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [served])))).toThrow("the reading gives servedModels");
  });

  it("refuses a probe log of another name, or whose rules are not those of the runs (witnesses, Gemini review of #333)", () => {
    const named = launch(reading(undefined, (value) => (value.probe!.gateway.file = "gateway.jsonl")));
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [named])))).toThrow("candidates/claude-code-with-framing/run-01 cites gateway.jsonl as the log of its probe, where probe-gateway.jsonl is expected");
    const [first, ...rest] = PROBE.split("\n");
    const started = JSON.parse(first!) as { rules: Record<string, unknown> };
    const loose = [JSON.stringify({ ...started, rules: { ...started.rules, extra: true } }), ...rest].join("\n");
    const rules = launch(reading(undefined, () => {}, loose), { probe: loose });
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [rules])))).toThrow("candidates/claude-code-with-framing/run-01: the log of its probe runs with gateway rules");
  });

  it("refuses a reading of another digest, configuration or launch, or whose expected values are not those of the five runs (witnesses)", () => {
    const other = { ...launch(), conditions: JSON.stringify(reading(undefined, (value) => (value.checkedAt = "2026-12-21T00:00:00.000Z"))) };
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [other])))).toThrow("cites conditions.json with digest");
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [launch(reading(undefined, (entry) => (entry.launch = "run-02")))])))).toThrow("is a reading of run-02, where run-01 is expected");
    const expected = { ...expectedConditions(CLAUDE, KIT), ceilingMs: 1_800_000 };
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [launch(reading(expected))])))).toThrow("the reading expects ceilingMs");
  });

  it("refuses a framed configuration without a configuration without framing of its tool", () => {
    expect(() => checkCampaignConditions(campaign((value) => (value.plain = [])))).toThrow(`Configuration ${FRAMED_ID} has no configuration without framing of claude-code: its conditions have no expected values`);
  });

  it("refuses a campaign whose conditions nothing examines: no framed configuration, or one without launch (witnesses, review of #310)", () => {
    expect(() => checkCampaignConditions(campaign((value) => (value.framed = [])))).toThrow("The campaign has no framed configuration: its conditions are not evaluable");
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [])))).toThrow(`Configuration ${FRAMED_ID} has no launch: its conditions are not evaluable`);
  });

  it("refuses two configurations without framing of the tool: the expected values would depend on their order (witness, review of #310)", () => {
    expect(() => checkCampaignConditions(campaign((value) => value.plain.push({ id: "claude-code-without-framing-2", tool: "claude-code", runs: CLAUDE })))).toThrow(`Configuration ${FRAMED_ID} has 2 configurations without framing of claude-code: claude-code-without-framing, claude-code-without-framing-2`);
  });

  it("refuses a launch without its record, by that name (witness, review of #310)", () => {
    const { record: _, ...rest } = launch();
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.launches = [rest])))).toThrow("candidates/claude-code-with-framing/run-01 has no record of its launch");
  });

  it("refuses a framed configuration with a substituted run: the served model changed (witness)", () => {
    expect(() => checkCampaignConditions(campaign((value) => (value.framed[0]!.substituted = ["candidates/claude-code-with-framing/run-02"])))).toThrow(`Configuration ${FRAMED_ID} has a substituted run (candidates/claude-code-with-framing/run-02): the served model changed, a deviation that closes the reuse of the runs without framing`);
  });
});

// Revue de conception de #312, cas 4 (décision de Karim du 15/12) : une
// requête du prompt minimal refusée par la passerelle ne vérifie rien, même à
// côté d'une réponse 200 conforme. Le refus est construit sur une vraie
// requête de la sonde : aucun des dix runs de décembre n'en a.
const REFUSAL = "field service_plan is not relayed";
const PROBE_REFUSED = (() => {
  const request = JSON.parse(PROBE.split("\n").find((line) => line.includes('"kind":"request"'))!) as Record<string, unknown>;
  const { served: _, usage: __, ...rest } = request;
  return `${PROBE}${JSON.stringify({ ...rest, allowed: false, refusal: REFUSAL, status: 403, completed: false })}\n`;
})();

describe("a request of the minimal prompt refused by the gateway (case 4 of the review of #312)", () => {
  it("is read in the log of the probe, tunnels left out", () => {
    expect(refusedRequests(PROBE)).toEqual([]);
    expect(refusedRequests(PROBE_REFUSED)).toEqual([REFUSAL]);
  });

  it("makes a reading whose values all conform unverified, never a deviation nor conforming (witness)", () => {
    const expected = expectedConditions(CLAUDE, KIT);
    expect(readingCategory(asReading(reading()), expected)).toBe("conforming");
    expect(readingCategory(asReading(reading()), expected, [REFUSAL])).toBe("unverified");
    expect(readingCategory(asReading(reading(expected, (value) => found(value, "servedModels", ["claude-haiku-5-5"]))), expected, [REFUSAL])).toBe("deviation");
  });

  it("is accepted as a refused reading, and refused as the reading of a launch (witnesses)", () => {
    const value = reading(undefined, (entry) => (entry.outcome = "unverified"), PROBE_REFUSED);
    const path = "results/conditions/claude-code-with-framing/20261220T100000Z";
    const refusedReading = { path, configuration: FRAMED_ID, text: JSON.stringify(value), addedIn: "c050", rewrittenIn: [], probeGateway: PROBE_REFUSED };
    expect(() => checkCampaignConditions(campaign((c) => ((c.refused = [refusedReading]), (c.listed = [path]))))).not.toThrow();
    const conforming = launch(reading(undefined, () => {}, PROBE_REFUSED), { probe: PROBE_REFUSED });
    expect(() => checkCampaignConditions(campaign((c) => (c.framed[0]!.launches = [conforming])))).toThrow(`candidates/claude-code-with-framing/run-01: the gateway refused a request of its probe (${REFUSAL})`);
  });
});

// Décision de Karim du 23/12 (#312, PR #337) : une réponse 200 sans modèle
// servi, à côté d'une réponse conforme, n'est lue que dans un relevé refusé.
// Construit sur la vraie réponse 200 de la sonde : son modèle servi est retiré
// ou remplacé.
describe("an answer 200 without served model next to a named one, in the log of the minimal prompt (decision of 23/12)", () => {
  const answered = PROBE.split("\n").find((line) => line.includes('"status":200'))!;
  const blind = answered.replace('"served":"claude-sonnet-5-5",', "");
  const other = answered.replace('"served":"claude-sonnet-5-5"', '"served":"claude-haiku-5-5"');
  const BLIND = `${PROBE}${blind}\n`;
  const BLIND_AND_OTHER = `${BLIND}${other}\n`;
  const path = "results/conditions/claude-code-with-framing/20261223T100000Z";
  // Ce qu'agent-run écrit : la valeur du modèle servi que le lecteur rend.
  const refused = (probe: string, outcome: "unverified" | "deviation", servedModels?: string[]) => {
    const value = reading(undefined, (entry) => {
      entry.outcome = outcome;
      for (const condition of entry.conditions) if (condition.name === "servedModels" || condition.name === "serviceTiers") delete condition.found;
      if (servedModels !== undefined) found(entry, "servedModels", servedModels);
    }, probe);
    return campaign((c) => ((c.refused = [{ path, configuration: FRAMED_ID, text: JSON.stringify(value), addedIn: "c050", rewrittenIn: [], probeGateway: probe }]), (c.listed = [path])));
  };

  it("is accepted in a refused reading, as unverified (witness)", () => {
    expect(blind).not.toContain('"served"');
    expect(() => checkCampaignConditions(refused(BLIND, "unverified"))).not.toThrow();
  });

  it("is a deviation in a refused reading as soon as one answer names another model, whatever the reading says (witness)", () => {
    expect(() => checkCampaignConditions(refused(BLIND_AND_OTHER, "deviation", ["claude-haiku-5-5", "claude-sonnet-5-5"]))).toThrow(`${path} is a deviation (servedModels)`);
    // Un relevé qui tait l'autre modèle ne passe pas pour « non vérifié ».
    expect(() => checkCampaignConditions(refused(BLIND_AND_OTHER, "unverified"))).toThrow(`${path}: the reading gives servedModels none, where its probe shows ["claude-haiku-5-5","claude-sonnet-5-5"]`);
  });

  it("is read against each of several expected models (review of #337, witness)", () => {
    const expected = { ...expectedConditions(CLAUDE, KIT), servedModels: ["claude-opus-5-5", "claude-sonnet-5-5"] };
    expect(refusedServedConditions(BLIND, expected)).toEqual({});
    expect(refusedServedConditions(BLIND_AND_OTHER, expected)).toEqual({ servedModels: ["claude-haiku-5-5", "claude-sonnet-5-5"] });
  });

  it("is refused in the reading of a run, even one that says it conforms (witness)", () => {
    const run = launch(reading(undefined, () => {}, BLIND), { probe: BLIND });
    expect(() => checkCampaignConditions(campaign((c) => (c.framed[0]!.launches = [run])))).toThrow("The gateway answers 200 without served model, next to claude-sonnet-5-5: a different model could hide");
  });
});

describe("the readings refused by agent-run (point 8)", () => {
  const unverified = reading(
    undefined,
    (value) => {
      value.outcome = "unverified";
      found(value, "servedModels", undefined);
      found(value, "serviceTiers", undefined);
    },
    PROBE_429,
  );
  const refused = (value: Reading, probe = value === unverified ? PROBE_429 : PROBE) => ({ path: "results/conditions/claude-code-with-framing/20261220T100000Z", configuration: FRAMED_ID, text: JSON.stringify(value), addedIn: "c050", rewrittenIn: [] as string[], ...(value.probe === undefined ? {} : { probeGateway: probe }) });

  it("are added after G2, once, and never deleted (witnesses, Gemini review of #333)", () => {
    const at = (edit: (entry: ReturnType<typeof refused>) => void) => {
      const entry = refused(unverified);
      edit(entry);
      return campaign((value) => ((value.refused = [entry]), (value.listed = [entry.path])));
    };
    expect(() => checkCampaignConditions(at(() => {}))).not.toThrow();
    for (const commit of ["c040", "c030"]) {
      expect(() => checkCampaignConditions(at((entry) => (entry.addedIn = commit))), commit).toThrow(`results/conditions/claude-code-with-framing/20261220T100000Z is added in ${commit}, which does not follow the second freeze c040`);
    }
    expect(() => checkCampaignConditions(at((entry) => (entry.rewrittenIn = ["c060"])))).toThrow("results/conditions/claude-code-with-framing/20261220T100000Z is rewritten in c060: a reading of conditions is written once");
    expect(() => checkCampaignConditions(campaign((value) => (value.deleted = ["results/conditions/claude-code-with-framing/x/conditions.json"])))).toThrow("The history deletes results/conditions/claude-code-with-framing/x/conditions.json: a reading of conditions never leaves the history");
  });

  it("are listed by the campaign, every one", () => {
    expect(() => checkCampaignConditions(campaign((value) => ((value.refused = [refused(unverified)]), (value.listed = [refused(unverified).path]))))).not.toThrow();
    expect(() => checkCampaignConditions(campaign((value) => (value.refused = [refused(unverified)])))).toThrow("The campaign lists the refused readings none, where results/conditions/ holds results/conditions/claude-code-with-framing/20261220T100000Z");
    expect(() => checkCampaignConditions(campaign((value) => (value.listed = ["results/conditions/claude-code-with-framing/x"])))).toThrow("The campaign lists the refused readings");
  });

  it("are categorised again: an unverified reading that hides a deviation closes the reuse (witness)", () => {
    const hidden = reading(undefined, (value) => {
      value.outcome = "unverified";
      found(value, "toolVersion", "2.1.333 (Claude Code)");
      found(value, "servedModels", undefined);
      delete value.probe;
    });
    expect(readingCategory(asReading(hidden), expectedConditions(CLAUDE, KIT))).toBe("deviation");
    expect(() => checkCampaignConditions(campaign((value) => ((value.refused = [refused(hidden)]), (value.listed = [refused(hidden).path]))))).toThrow("results/conditions/claude-code-with-framing/20261220T100000Z is a deviation (toolVersion): the reuse of the runs without framing is closed for the campaign");
  });

  it("make a different service tier, or a missing value, unverified and never a deviation", () => {
    const tier = reading(undefined, (value) => found(value, "serviceTiers", ["priority"]));
    expect(readingCategory(asReading(tier), expectedConditions(CLAUDE, KIT))).toBe("unverified");
    expect(readingCategory(asReading(unverified), expectedConditions(CLAUDE, KIT))).toBe("unverified");
    expect(readingCategory(asReading(reading()), expectedConditions(CLAUDE, KIT))).toBe("conforming");
  });

  it("refuse a refused reading whose outcome is not its category recomputed (witness, review of #310)", () => {
    const claimed = reading(undefined, (value) => {
      found(value, "serviceTiers", ["priority"]);
      delete value.probe;
    });
    expect(() => checkCampaignConditions(campaign((value) => ((value.refused = [refused(claimed)]), (value.listed = [refused(claimed).path]))))).toThrow("results/conditions/claude-code-with-framing/20261220T100000Z says conforming, where its values make it unverified");
  });

  it("refuse an unverified reading without the log of its probe: nothing re-read the served values (witness, spec review of #310)", () => {
    const blind = reading(undefined, (value) => {
      value.outcome = "unverified";
      found(value, "servedModels", undefined);
      delete value.probe;
    });
    expect(() => checkCampaignConditions(campaign((value) => ((value.refused = [refused(blind)]), (value.listed = [refused(blind).path]))))).toThrow("results/conditions/claude-code-with-framing/20261220T100000Z is unverified without the log of its probe: not evaluable");
  });

  it("refuse a served model or service tier found while the probe got no answer 200 (witness, Gemini review of #333)", () => {
    const told = reading(
      undefined,
      (value) => {
        value.outcome = "unverified";
        found(value, "serviceTiers", undefined);
      },
      PROBE_429,
    );
    expect(() => checkCampaignConditions(campaign((value) => ((value.refused = [refused(told, PROBE_429)]), (value.listed = [refused(told, PROBE_429).path]))))).toThrow('results/conditions/claude-code-with-framing/20261220T100000Z: the reading gives servedModels ["claude-sonnet-5-5"], where its probe shows none');
  });

  it("let an unverified reading go without probe when a condition read before it is missing (contract of S3, Gemini review of #333)", () => {
    const early = reading(undefined, (value) => {
      value.outcome = "unverified";
      found(value, "toolVersion", undefined);
      found(value, "servedModels", undefined);
      found(value, "serviceTiers", undefined);
      delete value.probe;
    });
    expect(() => checkCampaignConditions(campaign((value) => ((value.refused = [refused(early)]), (value.listed = [refused(early).path]))))).not.toThrow();
  });

  it("refuse a refused reading whose values all conform: the comparison of agent-run is wrong", () => {
    const wrong = reading(undefined, (value) => (value.outcome = "unverified"));
    expect(() => checkCampaignConditions(campaign((value) => ((value.refused = [refused(wrong)]), (value.listed = [refused(wrong).path]))))).toThrow("results/conditions/claude-code-with-framing/20261220T100000Z is a refused reading whose values all conform");
  });
});
