// Le second gel d'une campagne `campaign/2` (spec 07, « Le second gel » ;
// ADR 0016 ; revue de conception de #310, point 6, validée par Karim le
// 16/12) : sur un historique donné en entrée.
//
// Fixtures : la vraie mesure de référence de tests/score/freeze.test.ts
// (exécution 46787663351, au commit 4658b8a,
// tests/fixtures/ci46787663351/PROVENANCE.md), dont seuls changent
// l'identifiant, le candidat et le commit du banc.
import { describe, expect, it } from "vitest";
import { SCORE_ALLOWLIST } from "../../scripts/score-allowlist.ts";
import type { CampaignFile, VersionedMeasure } from "../../score/campaign-file.ts";
import { measuredPath } from "../../score/configuration.ts";
import { REFERENCE_CANDIDATE } from "../../score/profile.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { BETWEEN_FREEZES_ALLOWLIST, checkCriteriaFreeze, type Exemption, exemptedMeasures, type FreezeHistory, type FreezeInputs, laterExemptions } from "../../score/freeze.ts";
import { FULL_REGISTRY_MEASURES, variant } from "../real-fixtures.ts";
import { input } from "./score-variants.ts";

const BASE = input(FULL_REGISTRY_MEASURES.reference);
// Historique linéaire : `c<rang>` sur 40 caractères.
const c = (rank: number) => `c${String(rank).padStart(39, "0")}`;
const rank = (commit: string) => Number(commit.slice(1));
const G1 = c(10);
const G2 = c(40);
const BENCH = c(80);
const PLAIN = "candidates/claude-code-without-framing/run-01";
const FRAMED = "candidates/claude-code-with-framing/run-01";

function measure(id: string, candidate: string, commit: string): VersionedMeasure {
  const copy = variant(BASE.measure, (m) => {
    m.measureId = id;
    m.counted = true;
    m.candidate.path = candidate;
    m.environment.benchCommit = commit;
  });
  return { path: `results/counted/${id}`, input: { measure: copy, oracle: BASE.oracle } };
}

const campaign = (extra: Partial<CampaignFile> = {}): CampaignFile => ({
  format: "campaign/2",
  criteriaFreeze: G1,
  secondFreeze: G2,
  betweenFreezes: [],
  admittedFixes: [],
  abandoned: [],
  benchCommit: BENCH,
  calibration: { file: "results/calibration/x.json", digest: "sha256:0" },
  references: [],
  remeasured: [],
  ...extra,
});

function history(changes: { commit: string; files: string[] }[] = []): FreezeHistory {
  return {
    isAncestor: (a, b) => rank(a) <= rank(b),
    changes: (from, to, paths) =>
      changes.filter(({ commit }) => rank(commit) > rank(from) && rank(commit) <= rank(to)).map(({ commit, files }) => ({ commit, files: files.filter((file) => paths.some((path) => file.startsWith(path))) })).filter(({ files }) => files.length > 0),
  };
}

const inputs = (file: CampaignFile, extra: Partial<FreezeInputs> = {}): FreezeInputs => ({
  campaign: file,
  hypothesisCommit: G1,
  configurations: [
    { id: "claude-code-without-framing", framed: false, declarationCommit: G1, added: [c(20)], candidates: [PLAIN] },
    { id: "claude-code-with-framing", framed: true, declarationCommit: c(30), added: [c(50)], candidates: [FRAMED] },
  ],
  versioned: [],
  previousAdmitted: [],
  ...extra,
});

const listed = (commit: string, files: string[]) => ({ commit, pr: 310, files, reason: "second freeze, two campaigns" });

describe("the order of the two freezes", () => {
  it("is accepted when G1 precedes G2, which precedes the bench commit and every framed run", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign()), history())).not.toThrow();
  });

  it("refuses a G2 before G1, equal to G1, or after the bench commit (witnesses)", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign({ secondFreeze: c(5) })), history())).toThrow(`The second freeze ${c(5)} does not follow the criteria freeze ${G1}`);
    expect(() => checkCriteriaFreeze(inputs(campaign({ secondFreeze: G1 })), history())).toThrow("does not follow the criteria freeze");
    expect(() => checkCriteriaFreeze(inputs(campaign({ secondFreeze: BENCH })), history())).toThrow(`The second freeze ${BENCH} does not precede the bench commit ${BENCH}`);
  });

  it("refuses a framed run added before G2, or at G2 (witness)", () => {
    const at = (commit: string): FreezeInputs => ({ ...inputs(campaign()), configurations: [{ id: "claude-code-with-framing", framed: true, declarationCommit: c(30), added: [commit], candidates: [FRAMED] }] });
    expect(() => checkCriteriaFreeze(at(c(35)), history())).toThrow(`The second freeze ${G2} does not precede ${c(35)}, which adds a run or a record of configuration claude-code-with-framing`);
    expect(() => checkCriteriaFreeze(at(G2), history())).toThrow("The second freeze");
  });

  it("refuses a framed declaration after G2, and lets it follow G1", () => {
    const declared = (commit: string): FreezeInputs => ({ ...inputs(campaign()), configurations: [{ id: "claude-code-with-framing", framed: true, declarationCommit: commit, added: [c(60)], candidates: [FRAMED] }] });
    expect(() => checkCriteriaFreeze(declared(c(45)), history())).toThrow(`The declaration of configuration claude-code-with-framing, in ${c(45)}, does not precede the second freeze ${G2}`);
    expect(() => checkCriteriaFreeze(declared(G2), history())).not.toThrow();
  });

  it("keeps the configurations without framing under G1", () => {
    const late: FreezeInputs = { ...inputs(campaign()), configurations: [{ id: "claude-code-without-framing", framed: false, declarationCommit: c(15), added: [c(20)], candidates: [PLAIN] }] };
    expect(() => checkCriteriaFreeze(late, history())).toThrow("The declaration of configuration claude-code-without-framing");
  });
});

describe("what changes between G1 and G2", () => {
  it("lets score/ change in a file of the allowlist, when the change is listed with its files", () => {
    const changes = history([{ commit: c(20), files: ["score/freeze.ts", "score/conditions.ts", "report/load.ts"] }]);
    expect(() => checkCriteriaFreeze(inputs(campaign({ betweenFreezes: [listed(c(20), ["score/conditions.ts", "score/freeze.ts"])] })), changes)).not.toThrow();
  });

  it("refuses a change of score/ that is not listed, or listed with other files (witnesses)", () => {
    const changes = history([{ commit: c(20), files: ["score/freeze.ts", "score/conditions.ts"] }]);
    expect(() => checkCriteriaFreeze(inputs(campaign()), changes)).toThrow(`Commit ${c(20)} changes score/freeze.ts, score/conditions.ts between the two freezes, and is not listed in betweenFreezes`);
    expect(() => checkCriteriaFreeze(inputs(campaign({ betweenFreezes: [listed(c(20), ["score/freeze.ts"])] })), changes)).toThrow(`Commit ${c(20)} changes score/freeze.ts, score/conditions.ts, where betweenFreezes lists score/freeze.ts`);
  });

  it("refuses a listed change of a file of score/ out of the allowlist (witness)", () => {
    const changes = history([{ commit: c(20), files: ["score/hypothesis.ts"] }]);
    expect(() => checkCriteriaFreeze(inputs(campaign({ betweenFreezes: [listed(c(20), ["score/hypothesis.ts"])] })), changes)).toThrow(`Commit ${c(20)} changes score/hypothesis.ts, which no change between the two freezes may change`);
  });

  it("refuses a change of gates/ or oracle/ between the freezes, even listed (witnesses)", () => {
    for (const file of ["gates/audit.ts", "oracle/tests/login.spec.ts"]) {
      const changes = history([{ commit: c(20), files: [file] }]);
      expect(() => checkCriteriaFreeze(inputs(campaign({ betweenFreezes: [listed(c(20), [file])] })), changes), file).toThrow(`Commit ${c(20)} changes ${file} between the two freezes`);
    }
  });

  it("keeps the admitted fixes of the AS-IS campaign, and the advisory databases", () => {
    const changes = history([
      { commit: c(20), files: ["gates/audit.ts", "score/profile.ts"] },
      { commit: c(25), files: ["gates/tools/osv/db.json", "score/maven/db.json"] },
    ]);
    expect(() => checkCriteriaFreeze(inputs(campaign({ admittedFixes: [{ commit: c(20), pr: 270, reason: "bug fix" }] }), { previousAdmitted: [c(20)] }), changes)).not.toThrow();
  });

  it("admits between the freezes only the admitted fixes of the previous campaign (witnesses, Gemini review of #333)", () => {
    const changes = history([
      { commit: c(20), files: ["gates/audit.ts", "score/profile.ts"] },
      { commit: c(22), files: ["score/freeze.ts"] },
    ]);
    const fixes = [
      { commit: c(20), pr: 270, reason: "bug fix" },
      { commit: c(22), pr: 400, reason: "another fix" },
    ];
    expect(() => checkCriteriaFreeze(inputs(campaign({ admittedFixes: fixes }), { previousAdmitted: [c(20)] }), changes)).toThrow(`Commit ${c(22)} is an admitted fix before the second freeze ${G2}, where only the admitted fixes of the previous campaign are: a change between the freezes is listed in betweenFreezes`);
    expect(() => checkCriteriaFreeze(inputs(campaign({ admittedFixes: fixes, betweenFreezes: [listed(c(22), ["score/freeze.ts"])] }), { previousAdmitted: [c(20)] }), changes)).toThrow(`Commit ${c(22)} is an admitted fix before the second freeze`);
    const { previousAdmitted: _, ...without } = inputs(campaign({ admittedFixes: [fixes[0]!] }));
    expect(() => checkCriteriaFreeze(without, changes)).toThrow("The admitted fixes of the previous campaign are not given: the fixes between the freezes cannot be checked");
  });

  it("lets prompts/framing/ change before G2", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign()), history([{ commit: c(30), files: ["prompts/framing/pile.md"] }]))).not.toThrow();
  });

  it("refuses a listed change that changes nothing of score/ between the freezes", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign({ betweenFreezes: [listed(c(20), ["score/freeze.ts"])] })), history())).toThrow(`betweenFreezes lists ${c(20)}, which changes nothing of score/ between the two freezes`);
    expect(() => checkCriteriaFreeze(inputs(campaign({ betweenFreezes: [listed(c(50), ["score/freeze.ts"])] })), history([{ commit: c(50), files: ["score/freeze.ts"] }]))).toThrow();
  });
});

describe("what changes after G2", () => {
  it("never admits a change of the code of the provided stack, part of the framing kit (witnesses, spec review of #310)", () => {
    for (const file of ["runner/provided-stack/stack.ts", "fixtures/archive-service/server.ts"]) {
      const changes = history([{ commit: c(50), files: [file] }]);
      expect(() => checkCriteriaFreeze(inputs(campaign({ admittedFixes: [{ commit: c(50), pr: 400, reason: "fix" }] })), changes), file).toThrow(`Commit ${c(50)} changes ${file}, which no fix may change after the second freeze`);
    }
  });

  it("never admits a change of prompts/framing/, even admitted or listed (witness)", () => {
    const changes = history([{ commit: c(50), files: ["prompts/framing/skills/inventory/SKILL.md"] }]);
    expect(() => checkCriteriaFreeze(inputs(campaign()), changes)).toThrow(`Commit ${c(50)} changes prompts/framing/skills/inventory/SKILL.md, which no fix may change after the second freeze`);
    expect(() => checkCriteriaFreeze(inputs(campaign({ admittedFixes: [{ commit: c(50), pr: 400, reason: "fix" }] })), changes)).toThrow("which no fix may change after the second freeze");
  });

  it("admits a listed fix of score/, and refuses one that is not admitted", () => {
    const changes = history([{ commit: c(50), files: ["score/profile.ts"] }]);
    expect(() => checkCriteriaFreeze(inputs(campaign({ admittedFixes: [{ commit: c(50), pr: 400, reason: "fix" }] })), changes)).not.toThrow();
    expect(() => checkCriteriaFreeze(inputs(campaign()), changes)).toThrow(`Commit ${c(50)} changes score/profile.ts after the second freeze ${G2}, and is not an admitted fix of the campaign`);
  });
});

describe("the abandoned measures of a campaign with a second freeze", () => {
  const reference = measure("20261230T000100Z-c000000-reference-candidate", "fixtures/reference-candidate", c(60));
  const group = { benchCommit: c(60), measures: [reference.path], reason: "phase D restarted", fix: c(65) };

  it("lies between G2 and the bench commit", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign({ abandoned: [group] }), { versioned: [reference] }), history())).not.toThrow();
    const early = measure("20261220T000100Z-c000000-reference-candidate", "fixtures/reference-candidate", c(30));
    expect(() => checkCriteriaFreeze(inputs(campaign({ abandoned: [{ ...group, benchCommit: c(30), measures: [early.path], fix: c(35) }] }), { versioned: [early] }), history())).toThrow(`Abandoned measures of bench commit ${c(30)} are not between the second freeze ${G2} and the bench commit ${BENCH}`);
  });

  it("refuses a measure of a run between G1 and G2 that no list exempts (witness)", () => {
    const december = measure("20261211T172301Z-c000000-claude-code-without-framing-run-01", measuredPath(PLAIN), c(20));
    expect(() => checkCriteriaFreeze(inputs(campaign(), { versioned: [december] }), history())).toThrow(`Measure ${december.path} is at bench commit ${c(20)}, after the criteria freeze, and is not listed as abandoned`);
  });
});

describe("the allowlist of score/ that the score keeps", () => {
  it("is the allowlist of the verdict protections (scripts/score-allowlist.ts, #325)", () => {
    expect([...BETWEEN_FREEZES_ALLOWLIST]).toEqual([...SCORE_ALLOWLIST]);
  });
});

// Points 3 à 5 de la revue de conception de #310 : une mesure ne s'exempte que
// par une liste de chemins et de sha256, jamais par date, commit ou
// configuration.
describe("the measures exempted by a list", () => {
  const AS_IS_BENCH = c(20);
  const december = measure("20261211T172301Z-c000000-claude-code-without-framing-run-01", measuredPath(PLAIN), AS_IS_BENCH);
  const reference = measure("20261211T172136Z-c000000-reference-candidate", "fixtures/reference-candidate", AS_IS_BENCH);
  const FILES: Record<string, Record<string, string>> = {
    [december.path]: { "measure.json": `sha256:${"1".repeat(64)}`, "oracle.json": `sha256:${"2".repeat(64)}` },
    [reference.path]: { "measure.json": `sha256:${"3".repeat(64)}` },
  };
  const exemption = (extra: Partial<Exemption> = {}): Exemption => ({
    source: "prompts/framing/exempted-measures.json",
    benchCommit: AS_IS_BENCH,
    candidates: [measuredPath(PLAIN), "fixtures/reference-candidate"],
    measures: [december, reference].map(({ path }) => ({ path, files: { ...FILES[path]! } })),
    ...extra,
  });
  const run = (list: Exemption, versioned = [december, reference], files: (path: string) => Record<string, string> | undefined = (path) => FILES[path]) =>
    checkCriteriaFreeze(inputs(campaign(), { versioned, exemptions: [list], measureFiles: files }), history());

  it("exempts the listed measures, at the digests of their files", () => {
    expect(() => run(exemption())).not.toThrow();
  });

  it("refuses a measure that the list leaves out (witness)", () => {
    expect(() => run(exemption({ measures: exemption().measures.slice(1) }))).toThrow(`Measure ${december.path} is at bench commit ${AS_IS_BENCH}, after the criteria freeze, and is not listed as abandoned`);
  });

  it("refuses a listed path that is not a versioned measure (witness)", () => {
    expect(() => run(exemption(), [reference])).toThrow(`prompts/framing/exempted-measures.json lists ${december.path}, which is not a versioned measure`);
  });

  it("refuses a different digest, a file more, a file less (witnesses)", () => {
    const changed = (files: Record<string, string>) => exemption({ measures: [{ path: december.path, files }, exemption().measures[1]!] });
    expect(() => run(changed({ ...FILES[december.path]!, "oracle.json": `sha256:${"9".repeat(64)}` }))).toThrow(`prompts/framing/exempted-measures.json lists ${december.path} with other files or digests than it has`);
    expect(() => run(changed({ "measure.json": FILES[december.path]!["measure.json"]! }))).toThrow("with other files or digests than it has");
    expect(() => run(changed({ ...FILES[december.path]!, "evidence.json": `sha256:${"4".repeat(64)}` }))).toThrow("with other files or digests than it has");
  });

  it("refuses a measure listed twice, or of another bench commit or candidate (witnesses)", () => {
    expect(() => run(exemption({ measures: [...exemption().measures, exemption().measures[0]!] }))).toThrow(`prompts/framing/exempted-measures.json lists ${december.path} twice`);
    const later = measure("20261230T000000Z-c000000-claude-code-without-framing-run-01", measuredPath(PLAIN), c(60));
    const files = (path: string) => FILES[path] ?? { "measure.json": `sha256:${"5".repeat(64)}` };
    expect(() => run(exemption({ measures: [...exemption().measures, { path: later.path, files: files(later.path) }] }), [december, reference, later], files)).toThrow(`prompts/framing/exempted-measures.json lists ${later.path}, a measure of bench commit ${c(60)}, where it exempts measures of ${AS_IS_BENCH}`);
    expect(() => run(exemption({ candidates: ["fixtures/reference-candidate"] }))).toThrow(`prompts/framing/exempted-measures.json lists ${december.path}, a measure of ${measuredPath(PLAIN)}, which is not a candidate it exempts`);
  });
});

describe("the file of the exempted measures (point 3 of the review of #310)", () => {
  const AS_IS = "results/campaigns/20261211-fcd6236-as-is.json";
  const { secondFreeze: _second, betweenFreezes: _between, ...asIsFile } = campaign({ benchCommit: c(20), references: ["results/counted/ref-1", "results/counted/ref-2"] });
  const asIsText = `${JSON.stringify(asIsFile)}\n`;
  const entry = (path: string) => ({ path, files: { "measure.json": `sha256:${"1".repeat(64)}` } });
  const file = (extra: Record<string, unknown> = {}) => ({
    format: "exempted-measures/1",
    campaign: { file: AS_IS, digest: cited(sha256(asIsText)) },
    measures: [entry("results/counted/run-1")],
    references: [entry("results/counted/ref-1"), entry("results/counted/ref-2")],
    ...extra,
  });
  const previous = { path: AS_IS, text: asIsText, runs: [measuredPath(PLAIN)] };

  it("gives two lists: the runs of the AS-IS configurations and its five references", () => {
    expect(exemptedMeasures(file(), previous)).toEqual([
      { source: "prompts/framing/exempted-measures.json", benchCommit: c(20), candidates: [measuredPath(PLAIN)], measures: [entry("results/counted/run-1")] },
      { source: "prompts/framing/exempted-measures.json", benchCommit: c(20), candidates: ["fixtures/reference-candidate"], measures: [entry("results/counted/ref-1"), entry("results/counted/ref-2")] },
    ]);
  });

  it("refuses another format, another campaign, another digest of the AS-IS file (witnesses)", () => {
    expect(() => exemptedMeasures(file({ format: "exempted-measures/0" }), previous)).toThrow("prompts/framing/exempted-measures.json is in format exempted-measures/0");
    expect(() => exemptedMeasures(file({ campaign: { file: "results/campaigns/other.json", digest: cited(sha256(asIsText)) } }), previous)).toThrow(`prompts/framing/exempted-measures.json cites results/campaigns/other.json, where the measures it exempts are of ${AS_IS}`);
    expect(() => exemptedMeasures(file({ campaign: { file: AS_IS, digest: `sha256:${"0".repeat(64)}` } }), previous)).toThrow(`prompts/framing/exempted-measures.json cites ${AS_IS} with digest sha256:${"0".repeat(64)}`);
  });

  it("refuses references that are not those of the AS-IS file (witness)", () => {
    expect(() => exemptedMeasures(file({ references: [entry("results/counted/ref-1")] }), previous)).toThrow(`prompts/framing/exempted-measures.json lists the references results/counted/ref-1, where ${AS_IS} cites results/counted/ref-1, results/counted/ref-2`);
  });

  it("refuses an entry without path or digests", () => {
    expect(() => exemptedMeasures(file({ measures: [{ path: "results/counted/run-1", files: { "measure.json": "md5:0" } }] }), previous)).toThrow("prompts/framing/exempted-measures.json lists an entry without its path and the sha256 of its files");
    expect(() => exemptedMeasures(file({ measures: [{ path: "results/counted/run-1", files: {} }] }), previous)).toThrow("without its path and the sha256 of its files");
  });
});

describe("the measures of a later campaign, seen from the AS-IS campaign (point 5 of the review of #310)", () => {
  const AS_IS = "results/campaigns/20261211-fcd6236-as-is.json";
  const text = "{}\n";
  const listedMeasure = { path: "results/counted/new-1", files: { "measure.json": `sha256:${"1".repeat(64)}` } };
  const later = (previousCampaign: { file: string; digest: string }) => ({ path: "results/campaigns/later.json", file: campaign({ benchCommit: c(90), previousCampaign, measures: [listedMeasure] }), runs: [FRAMED] });

  it("exempts the measures listed by a campaign that follows it, at its digest", () => {
    expect(laterExemptions({ path: AS_IS, text }, [later({ file: AS_IS, digest: cited(sha256(text)) }), { path: "results/campaigns/other.json", file: campaign(), runs: [] }])).toEqual([{ source: "results/campaigns/later.json", benchCommit: c(90), candidates: [measuredPath(FRAMED), REFERENCE_CANDIDATE], measures: [listedMeasure] }]);
  });

  it("refuses a campaign that follows it at another digest (witness)", () => {
    expect(() => laterExemptions({ path: AS_IS, text }, [later({ file: AS_IS, digest: `sha256:${"0".repeat(64)}` })])).toThrow(`results/campaigns/later.json follows ${AS_IS} at digest sha256:${"0".repeat(64)}, where the file has ${cited(sha256(text))}`);
  });

  it("exempts only the measures of the candidates of that campaign and of the reference (witness, spec review of #310)", () => {
    const [exemption] = laterExemptions({ path: AS_IS, text }, [later({ file: AS_IS, digest: cited(sha256(text)) })]);
    const stray = measure("stray", "candidates/other/run-01/candidate", c(90));
    const files = { "measure.json": `sha256:${"1".repeat(64)}` };
    expect(() => checkCriteriaFreeze(inputs(campaign(), { exemptions: [{ ...exemption!, measures: [{ path: stray.path, files }] }], versioned: [stray], measureFiles: () => files }), history())).toThrow(`results/campaigns/later.json lists ${stray.path}, a measure of candidates/other/run-01/candidate, which is not a candidate it exempts`);
  });

  it("exempts the abandoned measures of that campaign, of its candidates (witness, Gemini review of #333)", () => {
    const abandoned = measure("abandoned-reference", REFERENCE_CANDIDATE, c(85));
    const group = { benchCommit: c(85), measures: [abandoned.path], reason: "phase D restarted", fix: c(88) };
    const next = later({ file: AS_IS, digest: cited(sha256(text)) });
    const exemptions = laterExemptions({ path: AS_IS, text }, [{ ...next, file: { ...next.file, abandoned: [group] } }]);
    expect(exemptions[1]).toEqual({ source: "results/campaigns/later.json", benchCommit: c(85), candidates: [measuredPath(FRAMED), REFERENCE_CANDIDATE], measures: [{ path: abandoned.path }] });
    // La relecture de l'AS-IS : sans G2, ses seules configurations sans cadrage.
    const { secondFreeze: _, betweenFreezes: _between, ...asIs } = campaign();
    const replay = (extra: Partial<FreezeInputs>) => inputs(asIs, { configurations: [inputs(asIs).configurations[0]!], measureFiles: () => ({}), ...extra });
    expect(() => checkCriteriaFreeze(replay({ versioned: [abandoned] }), history())).toThrow(`Measure ${abandoned.path} is at bench commit ${c(85)}, after the criteria freeze, and is not listed as abandoned`);
    expect(() => checkCriteriaFreeze(replay({ versioned: [abandoned], exemptions: [exemptions[1]!] }), history())).not.toThrow();
    const stray = measure("abandoned-stray", "candidates/other/run-01/candidate", c(85));
    expect(() => checkCriteriaFreeze(replay({ versioned: [stray], exemptions: [{ ...exemptions[1]!, measures: [{ path: stray.path }] }] }), history())).toThrow(`results/campaigns/later.json lists ${stray.path}, a measure of candidates/other/run-01/candidate, which is not a candidate it exempts`);
  });

  it("refuses a campaign that follows it without the list of its measures", () => {
    const { measures: _, ...rest } = later({ file: AS_IS, digest: cited(sha256(text)) }).file;
    expect(() => laterExemptions({ path: AS_IS, text }, [{ path: "results/campaigns/later.json", file: rest, runs: [FRAMED] }])).toThrow("results/campaigns/later.json follows another campaign and does not list its measures");
  });
});
