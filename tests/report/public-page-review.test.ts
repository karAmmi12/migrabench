// Corrections de la revue de Gemini de la PR #271 et N des arrêts comptés
// (#286). Comme tests/report/campaign-page.test.ts, la campagne comptée n'a
// pas tourné : le modèle part de la démonstration versionnée
// (results/campaigns/20261203-25755f0-reference.json), déclarée comptée en
// mémoire, avec une section de configuration bâtie sur la section du candidat
// d'essai et un run interrompu compté ajouté (D3 de score/tool-profile.ts :
// non corrigé ou perdu, non complet). Les journaux sont ceux, versionnés, des
// runs de contrôle.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { guideContext, renderGuidePages } from "../../report/guide.ts";
import { measureAnchor } from "../../report/html.ts";
import { checkStatements, configurationJournals, controlEvidence, runJournals } from "../../report/load.ts";
import { type ReportConfiguration, type ReportModel, type ReportSection, reportModel } from "../../report/model.ts";
import { limits, notCompared, quotaBlock, renderPublic } from "../../report/public.ts";
import { quotaWaits } from "../../report/quota.ts";
import { countedStops, runOrder } from "../../report/runs.ts";
import { renderTechnical } from "../../report/technical.ts";
import type { ConfigurationFile, Provenance } from "../../score/configuration.ts";
import { runCountOf, toolProfile } from "../../score/tool-profile.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { demonstrationInputs } from "./demonstration.ts";

const CONTROL = "fixtures/control-runs";
const FLASH_LITE = `${CONTROL}/antigravity-cli-flash-lite-as-is/20261206T220439Z/provenance`;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");

const base = reportModel(demonstrationInputs());
const demonstration = base.sections[0] as ReportSection;
const STOP = "20261209T000000Z-interrupted-run";
const declared = { tool: "antigravity-cli", framing: "without-framing", model: "gemini-3.5-flash-lite", effort: "high", offer: "offre gratuite d'AI Studio", customModel: true };
const header = { substituted: [], interruptions: [STOP], stoppedAtCeiling: [], stoppedAtUsageLimit: [], stoppedAtModelServer: [], remeasured: [], benchFailures: [], relaunch: { relaunched: [], counted: [STOP] }, effortNotChecked: [], annexModels: [], gateway: [] };
const stopped: ReportSection = {
  ...demonstration,
  kind: "configuration",
  label: "antigravity-cli, without-framing",
  declared,
  quota: demonstration.measures.map(({ measureId }) => ({ measureId, quota: quotaWaits(read(`${FLASH_LITE}/gateway.jsonl`)) })),
  profile: {
    ...demonstration.profile,
    header,
    notComplete: { ...demonstration.profile.notComplete, interrupted: [STOP] },
    traps: demonstration.profile.traps.map((line) => ({ ...line, notFixedOrLost: [...line.notFixedOrLost, STOP], notComplete: [...line.notComplete, STOP] })),
  },
};
const campaign: ReportModel = { ...base, evidence: controlEvidence(ROOT), demonstration: false, statements: "as-is", sections: [stopped], hypothesis: { status: "refused-no-run", message: "no run" } };
const n = runCountOf(stopped.profile);

describe("a counted interrupted run (blocking point 4)", () => {
  const page = renderPublic(campaign);

  it("is counted in N of the public page, so that k never exceeds N", () => {
    expect(n).toBe(stopped.measures.length + 1);
    expect(text(page)).toContain(`${n} runs`);
    for (const line of stopped.profile.traps) {
      expect(text(page)).toContain(`${line.notFixedOrLost.length} sur ${n}`);
      expect(line.notFixedOrLost.length).toBeLessThanOrEqual(n);
    }
  });

  it("has its own number after the measured runs, never run0, and a link to its row in the technical page", () => {
    expect(page).not.toMatch(/>run0</);
    expect(page).toContain(`href="technical.html#${measureAnchor(STOP)}" title="${STOP}">run${n}<`);
    const technical = renderTechnical(campaign);
    expect(technical).toContain(`id="${measureAnchor(STOP)}"`);
    expect(technical).not.toMatch(/>run 0</);
    expect(text(technical)).toContain(`run ${n}`);
  });

  it("has the same N in the guide", () => {
    const trap = base.traps[0]?.id as string;
    const guide = [
      { file: "migrer.md", markdown: `# Migrer avec un agent\n\n{#migrer-mesure · mesuré · migration · ${base.campaign.path}#${trap}}\nLe piège laissé se lit dans le tableau.` },
      { file: "verifier.md", markdown: "# Vérifier une migration faite par un agent\n\n{#verifier-audit · observé · vérification · docs/formation/journal/137-audit-dependances-osv-scanner.md}\nAuditez les dépendances sur un fichier de verrouillage relu." },
    ];
    const html = renderGuidePages(guide, guideContext(ROOT, campaign)).get("migrer.md")?.html ?? "";
    expect(html).toContain(`sur ${n}`);
  });
});

describe("the quota wait", () => {
  const ids = stopped.measures.map(({ measureId }) => measureId);
  const withQuota = (...quotas: ReportSection["quota"][number]["quota"][]) => ({ ...stopped, quota: quotas.map((quota, index) => ({ measureId: ids[index] as string, quota })) });

  it("is shown as not measured when no log of the gateway was read, never left out (blocking point 1)", () => {
    const unread = withQuota({ read: false }, { read: false });

    expect(text(quotaBlock(unread))).toContain("non mesuré");
    expect(text(notCompared({ ...campaign, sections: [unread] }))).not.toContain("comprend l'attente");
  });

  it("writes « au moins » for a wait with a refusal without restart, and keeps it out of the spread (blocking point 2)", () => {
    const shown = text(quotaBlock(withQuota({ read: true, refusals: 3, waits: 1, waitedMs: 7000, unresumed: 1, unavailable: 0 }, { read: true, refusals: 1, waits: 1, waitedMs: 5000, unresumed: 0, unavailable: 0 })));

    expect(shown).toContain("au moins 7 s");
    expect(shown).toContain("de 5 s à 5 s");
  });

  it("is not measured for a run whose every refusal has no restart (blocking point 2)", () => {
    const shown = text(quotaBlock(withQuota({ read: true, refusals: 1, waits: 0, waitedMs: 0, unresumed: 1, unavailable: 0 }, { read: true, refusals: 1, waits: 1, waitedMs: 5000, unresumed: 0, unavailable: 0 })));

    expect(shown).toContain("non mesurée : 1 refus sans reprise");
    expect(shown).not.toContain("de 0 s");
  });
});

// Relecture ciblée de #287 (points 1 et 2) : le relevé et les journaux se
// lisent au commit qui ajoute le run, par la fonction de score/, et une
// vérification d'empreinte qui doute refuse.
const provenanceText = (file: string) => read(`${FLASH_LITE}/${file}`);
const flashLite = (agentRun: string = provenanceText("agent-run.json")): Provenance => ({ agentRun, journal: provenanceText("session.jsonl"), gateway: provenanceText("gateway.jsonl") });
const record = () => JSON.parse(provenanceText("agent-run.json")) as Record<string, unknown>;
const journalsOf = (texts: Provenance, required = true) => runJournals(texts, "run/provenance", "antigravity-cli", "api-key", required);

describe("the journals of a run, checked against agent-run.json (blocking point 1)", () => {
  it("reads the journals that agent-run.json cites, at their digest", () => {
    expect(journalsOf(flashLite()).quota).toEqual({ read: true, refusals: 7, waits: 6, waitedMs: 289_429, unresumed: 0, unavailable: 0 });
  });

  it.each([
    ["2a, a record that is not JSON", () => "{ not json"],
    ["2b, a record that is null", () => "null"],
    ["2c, a record without its journal", () => JSON.stringify({ ...record(), journal: undefined })],
    ["2d, a journal named other than session.jsonl", () => JSON.stringify({ ...record(), journal: { ...(record()["journal"] as object), file: "other.jsonl" } })],
    ["2e, a gateway log named other than gateway.jsonl", () => JSON.stringify({ ...record(), gateway: { ...(record()["gateway"] as object), file: "other.jsonl" } })],
    ["a relayed run whose record cites no gateway log", () => JSON.stringify({ ...record(), gateway: undefined })],
  ])("refuses %s, never reading a journal without its digest", (_name, agentRun) => {
    expect(() => journalsOf(flashLite(agentRun()))).toThrow(/^run\/provenance\/agent-run\.json /);
  });

  it("refuses a gateway log with another digest, or cited and absent", () => {
    expect(() => journalsOf({ ...flashLite(), gateway: `${provenanceText("gateway.jsonl")}\n` })).toThrow(/digest/);
    const { gateway: _gateway, ...withoutGateway } = flashLite();
    expect(() => journalsOf(withoutGateway)).toThrow(/digest/);
  });

  it("refuses a counted run without agent-run.json, and reads no gateway log for a demonstration without one", () => {
    const { agentRun: _agentRun, ...withoutRecord } = flashLite();
    expect(() => journalsOf(withoutRecord)).toThrow(/^run\/provenance\/agent-run\.json /);
    expect(journalsOf(withoutRecord, false).quota).toEqual({ read: false });
  });
});

describe("the journals of a run, read at the commit that adds it (blocking point 2)", () => {
  const repo = mkdtempSync(join(tmpdir(), "migrabench-added-in-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=bench", "-c", "user.email=bench@example.invalid", ...args], { encoding: "utf8" });
  const candidate = "candidates/antigravity-cli-without-framing/run-01";
  mkdirSync(join(repo, candidate), { recursive: true });
  cpSync(join(ROOT, FLASH_LITE), join(repo, candidate, "provenance"), { recursive: true });
  git("init", "--quiet");
  git("add", ".");
  git("commit", "--quiet", "-m", "run");
  const added = git("rev-parse", "HEAD").trim();
  // 2f : un commit ultérieur efface les 429 et met l'empreinte à jour.
  const withoutRefusals = `${provenanceText("gateway.jsonl").split("\n").filter((line) => !line.includes('"status":429')).join("\n")}`;
  writeFileSync(join(repo, candidate, "provenance/gateway.jsonl"), withoutRefusals);
  writeFileSync(join(repo, candidate, "provenance/agent-run.json"), JSON.stringify({ ...record(), gateway: { file: "gateway.jsonl", digest: cited(sha256(withoutRefusals)) } }));
  git("commit", "--quiet", "-am", "429 erased, digest updated");
  afterAll(() => rmSync(repo, { recursive: true, force: true }));
  const file = { id: "antigravity-cli-without-framing", tool: "antigravity-cli", framing: "without-framing", directory: "candidates/antigravity-cli-without-framing", access: { mode: "api-key", offer: "offre" } } as unknown as ConfigurationFile;

  it("2f: a later commit that erases the 429 and updates the digest changes nothing", () => {
    expect(git("rev-parse", "HEAD").trim()).not.toBe(added);
    expect(configurationJournals(repo, file, candidate)).toMatchObject({ commit: added, journals: { quota: { read: true, refusals: 7, waitedMs: 289_429 } } });
  });
});

// Point 3 et 4 : un vrai toolProfile, sur la configuration de la
// démonstration à laquelle s'ajoutent deux arrêts comptés, une panne du banc
// à 01:00 puis une interruption à 02:00 (rangés par heure, comme
// score/configuration.ts les rend).
const BENCH = "interruptions/antigravity-cli-without-framing/20261209T010000Z";
const INTERRUPTED = "interruptions/antigravity-cli-without-framing/20261209T020000Z";
const demonstrationConfiguration = (demonstrationInputs().configurations[0] as ReportConfiguration).configuration;
const bench = { record: BENCH, stoppedAt: "2026-12-09T01:00:00.000Z", cause: "bench" as const, reason: "gateway-lost" as const };
const interrupted = { record: INTERRUPTED, stoppedAt: "2026-12-09T02:00:00.000Z", cause: "interrupted" as const, signal: "SIGINT" };
const realProfile = toolProfile({ ...demonstrationConfiguration, agent: { substituted: [], relaunched: [], counted: [bench, interrupted], benchFailures: [{ ...bench, diagnostic: "diagnostic" }] } });
const real: ReportSection = { ...stopped, profile: realProfile, quota: [] };
const realCampaign: ReportModel = { ...campaign, sections: [real] };
const measured = demonstration.measures.length;

// Dernière relecture de #287, point 1 : un journal de la passerelle cité par
// le relevé se vérifie même quand l'outil ne le lit pas. Le run de contrôle
// de Codex hors campagne cite le sien ; lu ici en accès par abonnement, où
// Codex ne passe pas par la passerelle.
const CODEX = `${CONTROL}/codex-cli-off-campaign/20261206T132247Z/provenance`;
const codex = (agentRun: string = read(`${CODEX}/agent-run.json`)): Provenance => ({ agentRun, journal: read(`${CODEX}/session.jsonl`), gateway: read(`${CODEX}/gateway.jsonl`) });
const codexJournals = (texts: Provenance) => runJournals(texts, "run/provenance", "codex-cli", "subscription", true);
const FORGED = `sha256:${"0".repeat(64)}`;

describe("a gateway log cited for a tool that does not read it (last review, point 1)", () => {
  it("passes at its digest (witness)", () => {
    expect(codexJournals(codex()).quota).toBeUndefined();
  });

  it("is refused with a forged digest", () => {
    const record = JSON.parse(read(`${CODEX}/agent-run.json`)) as Record<string, Record<string, unknown>>;
    const forged = JSON.stringify({ ...record, gateway: { ...record["gateway"], digest: FORGED } });

    expect(() => codexJournals(codex(forged))).toThrow(`run/provenance/gateway.jsonl does not have the digest ${FORGED} that run/provenance/agent-run.json cites`);
  });

  it("is refused when cited and absent", () => {
    const { gateway: _gateway, ...withoutGateway } = codex();

    expect(() => codexJournals(withoutGateway)).toThrow(`run/provenance/gateway.jsonl does not have the digest ${JSON.parse(read(`${CODEX}/agent-run.json`)).gateway.digest} that run/provenance/agent-run.json cites`);
  });
});

describe("counted stops of a real tool profile", () => {
  it("are numbered after the measured runs, by the hour they stopped (point 4)", () => {
    expect(runOrder(real)).toEqual([...demonstration.measures.map(({ measureId }) => measureId), BENCH, INTERRUPTED]);
    const technical = renderTechnical(realCampaign);
    expect(technical.indexOf(`id="${measureAnchor(BENCH)}"><td>run ${measured + 1}</td>`)).toBeGreaterThan(-1);
    expect(technical.indexOf(`id="${measureAnchor(INTERRUPTED)}"><td>run ${measured + 2}</td>`)).toBeGreaterThan(technical.indexOf(`id="${measureAnchor(BENCH)}"`));
  });

  it("are listed in the head of the public profile in the order of the runs (last review, point 2)", () => {
    expect(text(renderPublic(realCampaign))).toContain(`(non complètes : run${measured + 1} run${measured + 2} )`);
  });

  it("are each found in the stops that the profile counts, or refused (last review, point 3)", () => {
    expect(countedStops(real)).toEqual([
      { record: BENCH, cause: "bench-failure" },
      { record: INTERRUPTED, cause: "interrupted" },
    ]);
    const header = realProfile.header as NonNullable<typeof realProfile.header>;
    const ghost = { ...real, profile: { ...realProfile, header: { ...header, relaunch: { ...header.relaunch, counted: [BENCH, "ghost"] } } } };
    expect(() => countedStops(ghost)).toThrow(`ghost is a counted stop of section ${real.label} that its profile counts neither as interrupted nor as a bench failure`);
  });

  it("are linked to their row of stops in the cost blocks, never left empty (point 3)", () => {
    const publicPage = renderPublic(realCampaign);
    const start = publicPage.indexOf('<span class="neutral">pas de comparaison possible</span> : ');
    const cell = publicPage.slice(start, publicPage.indexOf("</ul>", start));
    expect(cell).toContain(`<a href="technical.html#${measureAnchor(BENCH)}" title="${BENCH}">run${measured + 1}</a>`);
    expect(cell).toContain(`<a href="technical.html#${measureAnchor(INTERRUPTED)}" title="${INTERRUPTED}">run${measured + 2}</a>`);
    // Le candidat d'essai : un seul lancement, mesuré cinq fois ; plus les deux arrêts.
    expect(realProfile.cost.runs.length).toBe(3);
    expect(cell).toContain("3 lancements de l&#39;agent");
    const technical = renderTechnical(realCampaign);
    const table = (caption: string) => technical.slice(technical.indexOf(caption), technical.indexOf("</table>", technical.indexOf(caption)));
    for (const caption of ["<caption>Coût", "<caption>Journaux de l'agent"]) {
      expect(table(caption)).toContain(`<a href="#${measureAnchor(BENCH)}">run ${measured + 1}</a>`);
      expect(table(caption)).toContain(`<a href="#${measureAnchor(INTERRUPTED)}">run ${measured + 2}</a>`);
    }
  });
});

describe("the statements and the limits", () => {
  it("refuses the AS-IS statements on a demonstration campaign", () => {
    expect(() => checkStatements("as-is", true)).toThrow(/demonstration/);
  });

  it("names the statements it refuses, whatever the campaign (remark 6)", () => {
    expect(() => checkStatements("other", true)).toThrow('report/report.json gives "statements": "other", where "as-is" (a counted campaign only) or "none" is expected');
    expect(() => checkStatements("other", false)).toThrow('report/report.json gives "statements": "other", where "as-is" (a counted campaign only) or "none" is expected');
  });

  it("writes « non mesurée » for the wait of an unread log (remark 5)", () => {
    const unread = { ...stopped, quota: [{ measureId: stopped.measures[0]?.measureId as string, quota: { read: false as const } }] };
    expect(text(quotaBlock(unread))).toContain("run1 : non mesurée : le journal de la passerelle manque, est illisible ou n'est pas cité par le relevé du run");
  });

  it("says that Hydrogen was cut by a daily quota", () => {
    expect(text(limits(campaign))).toMatch(/Gemini 4 Hydrogen a été coupé par son quota par jour/);
  });

  it("links ADR 0012 for the price of Sonnet dated 03/12/2026", () => {
    expect(limits(campaign)).toContain("docs/adr/0012-campagne-as-is-a-budget-nul.md");
  });

  it("writes the custom model limit once for two configurations that declare the same", () => {
    const twice = text(limits({ ...campaign, sections: [stopped, { ...stopped, label: "antigravity-cli, with-framing", declared: { ...declared, framing: "with-framing" } }] }));

    expect(twice.split("trouvée dans le binaire").length - 1).toBe(1);
  });
});
