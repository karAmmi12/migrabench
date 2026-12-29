// La page publique d'une campagne comptée (#240 ; revue de conception validée
// par Karim le 07/12). La campagne n'a pas tourné : les blocs sont testés sur
// les vrais journaux des runs de contrôle, jamais comptés, et sur le modèle de
// la démonstration pour leur place dans la page.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { checkStatements, controlEvidence, runJournals } from "../../report/load.ts";
import { type ReportModel, type ReportSection, reportModel } from "../../report/model.ts";
import { examplePreview } from "../../report/preview.ts";
import { counters, limits, notCompared, quotaBlock, renderPublic, toolTitle } from "../../report/public.ts";
import { quotaWaits } from "../../report/quota.ts";
import { renderTechnical } from "../../report/technical.ts";
import { MANUAL_FIGURES } from "../../report/wording.ts";
import { demonstrationInputs } from "./demonstration.ts";

const CONTROL = "fixtures/control-runs";
const FLASH_LITE = `${CONTROL}/antigravity-cli-flash-lite-as-is/20261206T220439Z/provenance`;
const HYDROGEN = `${CONTROL}/antigravity-cli-as-is/20261205T155029Z/provenance`;
const CLAUDE = `${CONTROL}/claude-code-as-is/20261205T153702Z/provenance`;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const gateway = (provenance: string) => read(`${provenance}/gateway.jsonl`);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");

describe("the wait after a quota refusal", () => {
  // Relevé aussi à part sur le journal : 289 429 ms.
  // 7 réponses 429, dont deux de suite : 6 attentes, de la première à la
  // requête servie suivante (G8).
  it("runs from the first 429 of a series to the next request served", () => {
    expect(quotaWaits(gateway(FLASH_LITE))).toEqual({ read: true, refusals: 7, waits: 6, waitedMs: 289_429, unresumed: 0, unavailable: 0 });
  });

  it("keeps a refusal without a request served after it out of the wait", () => {
    expect(quotaWaits(gateway(HYDROGEN))).toEqual({ read: true, refusals: 1, waits: 0, waitedMs: 0, unresumed: 1, unavailable: 0 });
  });

  it("is zero only for a log that shows requests and no refusal", () => {
    expect(quotaWaits(gateway(CLAUDE))).toEqual({ read: true, refusals: 0, waits: 0, waitedMs: 0, unresumed: 0, unavailable: 0 });
  });

  // Lignes réelles du journal de FLASH_LITE : le premier 429 et la requête
  // servie qui le suit, le 429 déplacé sur une route qui ne génère pas mais
  // dont la chaîne de requête finit par `:generateContent` (#281).
  it("counts no refusal on a route that does not generate, whatever its query string", () => {
    const lines = gateway(FLASH_LITE).split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
    const refused = lines.findIndex((line) => line["status"] === 429);
    const served = lines.slice(refused).find((line) => line["status"] === 200);
    const counting = { ...lines[refused], path: "/v1beta/models/gemini-3.5-flash-lite:countTokens?alt=:generateContent" };
    const log = [counting, served].map((line) => JSON.stringify(line)).join("\n");

    expect(quotaWaits(log)).toEqual({ read: true, refusals: 0, waits: 0, waitedMs: 0, unresumed: 0, unavailable: 0 });
  });

  it.each([
    ["no log", undefined],
    ["a line that is not JSON", `${gateway(FLASH_LITE)}not json\n`],
    ["no request to the model", gateway(FLASH_LITE).split("\n")[0]],
  ])("is not measured with %s", (_name, log) => {
    expect(quotaWaits(log)).toEqual({ read: false });
  });
});

// Les journaux d'un run de contrôle tels que les lit report/load.ts (la
// lecture au commit qui ajoute le run est testée dans
// tests/report/public-page-review.test.ts).
describe("the log of the gateway read by report/load.ts", () => {
  const texts = { agentRun: read(`${FLASH_LITE}/agent-run.json`), journal: read(`${FLASH_LITE}/session.jsonl`), gateway: read(`${FLASH_LITE}/gateway.jsonl`) };

  it("gives the tokens of Antigravity and its quota wait", () => {
    const found = runJournals(texts, "run/provenance", "antigravity-cli", "api-key", true);

    expect(found.cost.values).toMatchObject({ inputTokens: 155783, outputTokens: 23977 });
    expect(found.quota).toMatchObject({ read: true, refusals: 7, waitedMs: 289_429 });
  });

  it("says not measured without a record nor a log of the gateway, where no record is required", () => {
    const found = runJournals({ journal: texts.journal }, "run/provenance", "antigravity-cli", "api-key", false);

    expect(found.cost.notMeasured).toEqual(["no-gateway-log"]);
    expect(found.quota).toEqual({ read: false });
  });
});

const base = reportModel(demonstrationInputs());
const evidence = controlEvidence(ROOT);
const quota = (measureId: string, provenance: string) => ({ measureId, quota: quotaWaits(gateway(provenance)) });
const demonstration = base.sections[0] as ReportSection;
const [first = { measureId: "" }, second = { measureId: "" }] = demonstration.measures;
const header = { substituted: [], interruptions: [], stoppedAtCeiling: [], stoppedAtUsageLimit: [], stoppedAtModelServer: [], remeasured: [], benchFailures: [], relaunch: { relaunched: [], counted: [] }, effortNotChecked: [], annexModels: [], gateway: [] };
const declared = { tool: "antigravity-cli", framing: "without-framing", model: "gemini-3.5-flash-lite", effort: "high", offer: "offre gratuite d'AI Studio", customModel: true };
const antigravity: ReportSection = { ...demonstration, kind: "configuration", label: "antigravity-cli, without-framing", declared, quota: [quota(first.measureId, FLASH_LITE), quota(second.measureId, HYDROGEN)], profile: { ...demonstration.profile, header } };
const campaign: ReportModel = { ...base, evidence, demonstration: false, statements: "as-is", sections: [antigravity], hypothesis: { status: "refused-no-run", message: "no run" } };

describe("the public page of a counted campaign", () => {
  it("names each tool with its model, effort and framing, read in its configuration", () => {
    expect(toolTitle(antigravity)).toBe("Antigravity CLI (Google), gemini-3.5-flash-lite, effort high, sans cadrage");
    expect(renderPublic(campaign)).toContain("<h2>Antigravity CLI (Google), gemini-3.5-flash-lite, effort high, sans cadrage</h2>");
  });

  it("announces the hypothesis as not tested, only while every configuration is without framing", () => {
    expect(text(renderPublic(campaign))).toContain("Non testée à ce stade : aucun run avec cadrage.");
    const framed = { ...campaign, sections: [{ ...antigravity, declared: { ...declared, framing: "with-framing" } }] };
    expect(text(renderPublic(framed))).toContain("Pas de verdict");
    expect(text(renderPublic({ ...campaign, hypothesis: { status: "refused", message: "history" } }))).not.toContain("Non testée à ce stade");
  });

  it("shows the five counters of the head, zero included", () => {
    const shown = text(counters(antigravity));

    expect(shown).toContain("Modèle substitué : 0");
    expect(shown).toContain("Interruptions : 0");
    expect(shown).toContain("Pannes du banc pendant l'agent : 0");
    expect(shown).toContain("Arrêts au plafond de durée : 0");
    expect(shown).toContain("Remesures dues au banc : 0");
    expect(shown).not.toContain("limite d'usage");
  });

  it("says which stops were run again and which count, and adds the usage limits when there are some", () => {
    const stopped = { ...antigravity, profile: { ...antigravity.profile, header: { ...header, interruptions: ["a", "b"], benchFailures: [{ record: "c", reason: "gateway-lost" as const, duringAgent: true }, { record: "d", reason: "session-not-started" as const, duringAgent: false }], relaunch: { relaunched: ["a"], counted: ["b", "c"] }, stoppedAtUsageLimit: ["m"] } } };
    const shown = text(counters(stopped));

    expect(shown).toContain("Interruptions : 2 (1 relancé, 1 compté)");
    expect(shown).toContain("Pannes du banc pendant l'agent : 1 (0 relancé, 1 compté)");
    expect(shown).toContain("Arrêts par la limite d'usage de l'accès : 1");
  });

  // #315 : trois états affichés, un skill partiel à part, jamais compté comme
  // chargé. Valeurs des deux runs de contrôle cadrés
  // (tests/score/framing-usage.test.ts), puis un arrêt pour mémoire construit.
  it("shows the usage of the framing launch by launch, a partial skill apart, and nothing without framing", () => {
    const seen = { stack: { state: "yes" as const }, stackLost: { state: "no" as const }, memory: { state: "none" as const } };
    const framingUsage = [
      { record: first.measureId, launch: "run" as const, skills: { loaded: [], partial: ["migration-ecran"], notLoaded: ["inventaire-struts"], notMeasured: [] }, ...seen },
      { record: second.measureId, launch: "run" as const, skills: { loaded: ["inventaire-struts", "migration-ecran"], partial: [], notLoaded: [], notMeasured: [] }, ...seen, stack: { state: "no" as const } },
      { record: "results/interruptions/x/a", launch: "relaunched" as const, skills: { loaded: [], partial: [], notLoaded: [], notMeasured: [{ skill: "inventaire-struts", reason: "no journal" }, { skill: "migration-ecran", reason: "no journal" }] }, stack: { state: "unmeasured" as const, reason: "no log" }, stackLost: { state: "yes" as const, detail: "gone" }, memory: { state: "oom" as const, vmOomKills: 1, containers: ["application"] } },
      { record: "results/interruptions/x/b", launch: "counted" as const, skills: { loaded: ["inventaire-struts"], partial: [], notLoaded: [], notMeasured: [{ skill: "migration-ecran", reason: "no size" }] }, ...seen, stackLost: { state: "unmeasured" as const, reason: "unknown" }, memory: { state: "unmeasured" as const, reason: "VM", containers: ["agent"] } },
    ];
    const shown = text(counters({ ...antigravity, profile: { ...antigravity.profile, header: { ...header, framingUsage } } }));

    expect(shown).toContain("run1 : skills chargés : 0, partiels : 1, non chargés : 1 ; pile fournie utilisée : oui ; pile perdue : non ; arrêt pour mémoire : aucun");
    expect(shown).toContain("run2 : skills chargés : 2, partiels : 0, non chargés : 0 ; pile fournie utilisée : non");
    expect(shown).toContain("arrêt relancé, hors de N : skills chargés : 0, partiels : 0, non chargés : 0, non mesurés : 2 ; pile fournie utilisée : non mesuré ; pile perdue : oui ; arrêt pour mémoire : oui (conteneurs : application ; VM : 1)");
    expect(shown).toContain("arrêt compté : skills chargés : 1, partiels : 0, non chargés : 0, non mesurés : 1 ; pile fournie utilisée : oui ; pile perdue : non mesuré ; arrêt pour mémoire : non mesuré (conteneurs arrêtés : agent)");
    expect(text(counters(antigravity))).not.toContain("skills");
  });

  it("shows the quota wait run by run, the refusals without a restart apart, and never a 0 for an unread log", () => {
    const shown = text(quotaBlock(antigravity));

    expect(shown).toContain("4 min 49 s");
    expect(shown).toContain("1 refus sans reprise");
    expect(shown).toContain("borne haute");
    const unread = { ...antigravity, quota: [quota(first.measureId, FLASH_LITE), { measureId: second.measureId, quota: { read: false as const } }] };
    expect(text(quotaBlock(unread))).toContain("non mesuré");
    expect(quotaBlock({ ...antigravity, quota: [quota(first.measureId, CLAUDE)] })).toBe("");
  });

  it("compares neither the durations nor the tokens of the tools", () => {
    const shown = text(notCompared(campaign));

    expect(shown).toContain("Les durées des outils ne se comparent pas");
    expect(shown).toContain("celle d'Antigravity CLI (Google) comprend l'attente");
    expect(shown).toContain("Les jetons ne se comparent pas entre outils");
    expect(renderPublic(campaign)).toContain(notCompared(campaign));
  });

  it("writes the limits of ADR 0012, 0013 and 0014", () => {
    const shown = text(limits(campaign));

    expect(shown).toContain("comparaison à budget nul, pas entre les meilleurs modèles de chaque fournisseur");
    expect(shown).toContain("ni le quota gratuit ni le modèle local n'ont permis de mesurer un troisième outil");
    expect(shown).toContain("Gemini 3.5 Flash Lite et 3.1 Flash Lite sont les deux modèles gratuits du projet dont le quota (500 requêtes par jour) laisse finir un run ; le plus récent, 3.5 Flash Lite, a été retenu");
    expect(shown).not.toContain("le seul modèle gratuit");
    expect(shown).toContain("coupé par son quota par jour : un refus pour quota après 20 requêtes servies");
    expect(shown).toContain("la passerelle les a refusées, 24 fois, avec le motif « field reasoning.context is not relayed »");
    expect(shown).not.toContain("de lui-même");
    expect(shown).toContain("La télémétrie et tout appel hors du registre npm et de l'API du modèle déclarée sont bloqués");
    expect(shown).toContain("trouvée dans le binaire");
    expect(shown).not.toContain("lenteur du modèle local");
    expect(shown).not.toContain("ne sont envoyés à aucun service");
    expect(renderPublic(campaign)).toContain(limits(campaign));
    expect(text(renderTechnical(campaign))).toContain("borne basse");
  });

  it("writes the custom model limit only for a configuration that declares one", () => {
    expect(text(limits({ ...campaign, sections: [{ ...antigravity, declared: { ...declared, customModel: false } }] }))).not.toContain("trouvée dans le binaire");
  });

  it("keeps the statements of the AS-IS campaign out of any other report, and shows no demonstration banner", () => {
    expect(limits({ ...campaign, statements: "none", sections: [] })).toBe("");
    expect(renderPublic(campaign)).not.toContain("démonstration");
    expect(renderPublic(base)).not.toContain("budget nul");
    expect(renderPublic(base)).not.toContain("Les jetons ne se comparent pas");
  });

  it("refuses a counted report that does not say which statements it publishes", () => {
    expect(() => checkStatements(undefined, false)).toThrow(/statements/);
    expect(() => checkStatements("other", false)).toThrow(/statements/);
    expect(checkStatements("as-is", false)).toBe("as-is");
    expect(checkStatements(undefined, true)).toBe("none");
  });

  // Les relevés à la main ne sont pas des mesures du banc : chacun est tel
  // quel dans l'ADR qu'il cite.
  it.each(MANUAL_FIGURES)("quotes $value as $adr writes it", ({ value, adr }) => {
    expect(read(adr).replace(/\s+/g, " ")).toContain(value);
  });
});

describe("the preview on the control runs", () => {
  it("is announced as example data, never as results, and shows no trap nor flaw", () => {
    const shown = text(examplePreview(ROOT));

    expect(shown).toContain("Données d'exemple : runs de contrôle, jamais comptés.");
    expect(shown).toContain("4 min 49 s");
    expect(shown).not.toContain("Pièges : trouvés ou ratés");
    expect(shown).not.toContain("Failles connues");
  });
});
