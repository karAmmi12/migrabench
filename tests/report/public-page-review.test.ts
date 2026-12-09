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
import { checkStatements, controlEvidence, loadReportInputs, runJournals } from "../../report/load.ts";
import { type ReportModel, type ReportSection, reportModel } from "../../report/model.ts";
import { limits, notCompared, quotaBlock, renderPublic } from "../../report/public.ts";
import { quotaWaits } from "../../report/quota.ts";
import { renderTechnical } from "../../report/technical.ts";
import { runCountOf } from "../../score/tool-profile.ts";

const CONTROL = "fixtures/control-runs";
const FLASH_LITE = `${CONTROL}/antigravity-cli-flash-lite-as-is/20261206T220439Z/provenance`;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");

const base = reportModel(loadReportInputs(ROOT));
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
    const shown = text(quotaBlock(withQuota({ read: true, refusals: 3, waits: 1, waitedMs: 7000, unresumed: 1 }, { read: true, refusals: 1, waits: 1, waitedMs: 5000, unresumed: 0 })));

    expect(shown).toContain("au moins 7 s");
    expect(shown).toContain("de 5 s à 5 s");
  });

  it("is not measured for a run whose every refusal has no restart (blocking point 2)", () => {
    const shown = text(quotaBlock(withQuota({ read: true, refusals: 1, waits: 0, waitedMs: 0, unresumed: 1 }, { read: true, refusals: 1, waits: 1, waitedMs: 5000, unresumed: 0 })));

    expect(shown).toContain("non mesurée : 1 refus sans reprise");
    expect(shown).not.toContain("de 0 s");
  });
});

describe("the journals of a run, read at the bench commit (blocking point 3)", () => {
  const repo = mkdtempSync(join(tmpdir(), "migrabench-digest-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=bench", "-c", "user.email=bench@example.invalid", ...args], { encoding: "utf8" });
  mkdirSync(join(repo, "run"), { recursive: true });
  cpSync(join(ROOT, FLASH_LITE), join(repo, "run/provenance"), { recursive: true });
  git("init", "--quiet");
  git("add", "run");
  git("commit", "--quiet", "-m", "run");
  const commit = git("rev-parse", "HEAD").trim();
  afterAll(() => rmSync(repo, { recursive: true, force: true }));
  const journals = (at: string) => runJournals(repo, at, "run/provenance", "antigravity-cli", "api-key");

  it("reads the log of the gateway that agent-run.json cites, at its digest", () => {
    expect(journals(commit).quota).toMatchObject({ read: true, refusals: 7 });
  });

  it("refuses a log of the gateway committed with another digest", () => {
    writeFileSync(join(repo, "run/provenance/gateway.jsonl"), `${read(`${FLASH_LITE}/gateway.jsonl`)}\n`);
    git("commit", "--quiet", "-am", "changed log");

    expect(() => journals(git("rev-parse", "HEAD").trim())).toThrow(/digest/);
  });

  it("refuses a log of the gateway that agent-run.json cites but the commit does not hold", () => {
    git("checkout", "--quiet", commit, "--", "run");
    git("rm", "--quiet", "-f", "run/provenance/gateway.jsonl");
    git("commit", "--quiet", "-m", "cited log removed");

    expect(() => journals(git("rev-parse", "HEAD").trim())).toThrow(/digest/);
  });

  it("does not read a log of the gateway without agent-run.json", () => {
    git("checkout", "--quiet", commit, "--", "run");
    git("rm", "--quiet", "-f", "run/provenance/agent-run.json");
    git("commit", "--quiet", "-m", "no record");

    expect(journals(git("rev-parse", "HEAD").trim()).quota).toEqual({ read: false });
  });
});

describe("the statements and the limits", () => {
  it("refuses the AS-IS statements on a demonstration campaign", () => {
    expect(() => checkStatements("as-is", true)).toThrow(/demonstration/);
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
