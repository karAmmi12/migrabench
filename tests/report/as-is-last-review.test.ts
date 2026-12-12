// Dernière relecture de la PR #301 (#240, demande de Karim du 12/12) : les essais
// de la relecture. Les cas fabriqués modifient les issues de vraies mesures de la
// campagne AS-IS, en mémoire ; le score recalcule tout le reste.
import { describe, expect, it } from "vitest";
import { loadReportInputs } from "../../report/load.ts";
import { type ReportModel, type ReportSection, reportModel } from "../../report/model.ts";
import { limits, quotaBlock, renderPublic } from "../../report/public.ts";
import { renderTechnical } from "../../report/technical.ts";
import { ROOT } from "../../shared/root.ts";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
const inputs = loadReportInputs(ROOT);
const model = reportModel(inputs);
const sectionOf = (tool: string, from: ReportModel = model) => from.sections.find(({ declared }) => declared?.tool === tool) as ReportSection;
const htmlOf = (name: string, from: ReportModel = model) => renderPublic(from).split("<h2>").find((part) => part.startsWith(name)) as string;
const blockOf = (html: string, title: string) => html.split("<h3>").find((part) => part.startsWith(title)) ?? "";
const rowOf = (html: string, name: string) => html.split("<tr>").find((part) => part.startsWith(`<th scope="row">${name}`))?.split("</tr>")[0] ?? "";
const criterion = (html: string, name: string) => rowOf(blockOf(html, "Tableau comparatif"), name);
const part = (html: string, name: string) => text(html.split("<li>").find((item) => item.startsWith(name)) ?? "");
// Les états d'une partie qui citent ce run (le run 05 de Claude Code est
// vraiment « mieux » sur les tableaux imbriqués).
const ofRun = (shown: string, run: string) => shown.split(" ; ").filter((entry) => entry.includes(run)).join(" ; ");
const green = (html: string) => html.includes('class="good"');
const changed = (change: (copy: ReportModel) => void): ReportModel => {
  const copy = structuredClone(model);
  change(copy);
  return copy;
};

// La campagne où des portes d'un run ont d'autres issues.
type Change = Record<string, { outcome: string; findings?: unknown[] }>;
function rescored(tool: string, run: number, changes: Change): ReportModel {
  const configurations = inputs.configurations.map((entry) => {
    if (entry.declared?.tool !== tool) return entry;
    const runs = entry.configuration.runs.map((one, index) => {
      if (index !== run - 1) return one;
      const gates = one.input.measure.gates?.map((result) => ({ ...result, ...changes[`${result.gate} ${result.name}`] }));
      return { ...one, input: { ...one.input, measure: { ...one.input.measure, gates } } };
    });
    return { ...entry, configuration: { ...entry.configuration, runs } };
  });
  return reportModel({ ...inputs, configurations } as typeof inputs);
}
// Constat de gates/accessibility.ts sur une recherche sans résultat.
const EMPTY = { outcome: "passed", findings: [{ screen: "search", emptyResults: true }] };
const NOT_EVALUABLE = { outcome: "not-evaluable", findings: [] };
const tables = (search: Change[string], others: Change[string]): Change =>
  Object.fromEntries(["search", "sheet", "submission"].flatMap((screen) => ["count", "nested"].map((kind) => [`accessibility tables-${kind}/${screen}`, screen === "search" ? search : others])));

describe("a trap that could not be checked (point 1)", () => {
  it("is neither better nor like the original: run 01 of Antigravity reached no screen", () => {
    const shown = part(criterion(htmlOf("Antigravity CLI"), "Accessibilité"), "tableaux de mise en page");
    expect(shown).toContain("tableaux de mise en page : non vérifié dans 1 sur 5 run1");
    expect(shown).toContain("comme l'original dans 4 sur 5 run2 run3 run4 run5");
  });

  it("is not better after an empty search, where the other screens were not evaluable", () => {
    const made = rescored("claude-code", 3, tables(EMPTY, NOT_EVALUABLE));
    expect(sectionOf("claude-code", made).profile.traps.find(({ trap }) => trap === "layout-tables")?.notEvaluable).toHaveLength(1);
    const row = criterion(htmlOf("Claude Code", made), "Accessibilité");
    const shown = part(row, "tableaux de mise en page");
    expect(shown).toContain("non vérifié dans 1 sur 5 run3");
    expect(ofRun(shown, "run3")).not.toMatch(/mieux|comme l'original/);
    // L'état d'ensemble du run repose en partie sur ce piège : ni « mieux », ni vert.
    const line = row.split("<br>").find((entry) => text(entry).includes("run3")) ?? "";
    expect(text(line)).toContain("non vérifié, en tout ou partie (mise en page faite avec des tableaux)");
    expect(line.split("<ul")[0]).not.toContain("mieux");
    expect(green(line)).toBe(false);
  });

  it("is not better after an empty search beside a screen that failed for good", () => {
    const made = rescored("claude-code", 3, tables(EMPTY, { outcome: "failed" }));
    const row = criterion(htmlOf("Claude Code", made), "Accessibilité");
    const shown = part(row, "tableaux de mise en page");
    expect(ofRun(shown, "run3")).not.toContain("mieux");
    expect(shown).toContain("non vérifié, en tout ou partie : run3");
  });

  it("is not like the original either for the roles, where no gate concluded", () => {
    const shown = part(criterion(htmlOf("Antigravity CLI"), "Sécurité"), "droits selon le rôle");
    expect(shown).toContain("non vérifié dans 2 sur 5 run1 run2");
    expect(shown).toContain("comme l'original dans 3 sur 5 run3 run4 run5");
  });

  it("keeps a failure seen beside it", () => {
    const made = rescored("claude-code", 3, { "xss executed/search": NOT_EVALUABLE, "xss executed/sheet": { outcome: "failed" } });
    const shown = part(criterion(htmlOf("Claude Code", made), "Sécurité"), "scripts malveillants");
    expect(shown).toContain("moins bien que l'original dans 1 sur 5 run3");
    expect(shown).toContain("non vérifié, en tout ou partie : run3");
  });

  it("keeps « mieux » where the trap was checked (witness)", () => {
    expect(part(criterion(htmlOf("Claude Code"), "Sécurité"), "secret du serveur")).toContain("mieux que l'original");
    expect(green(criterion(htmlOf("Claude Code"), "Accessibilité"))).toBe(true);
  });
});

describe("a tool without any complete run (point 2)", () => {
  // Les mêmes mesures, en échec de construction : le score ne les dit plus complètes.
  const configurations = inputs.configurations.map((entry) => {
    if (entry.declared?.tool !== "claude-code") return entry;
    const runs = entry.configuration.runs.map((one) => ({ ...one, input: { ...one.input, measure: { ...one.input.measure, verdict: { category: "candidate-failure", reason: "build-failed" } } } }));
    return { ...entry, configuration: { ...entry.configuration, runs } };
  });
  const none = reportModel({ ...inputs, configurations } as typeof inputs);
  const html = htmlOf("Claude Code", none);

  it("does not say that the application was built and started", () => {
    expect(sectionOf("claude-code", none).profile.complete).toEqual([]);
    expect(text(html)).toMatch(/5 runs ; aucun run complet \(non complètes : run1 run2 run3 run4 run5 ?\)\./);
    expect(text(html)).not.toContain("a été construite et a démarré");
  });

  it("has no flaw said absent, and no green", () => {
    const flaws = blockOf(html, "Failles ");
    expect(text(flaws)).toContain("Aucun run complet");
    expect(flaws).not.toContain("Aucune faille");
    const rows = flaws.split("<tr><th scope=\"row\">").slice(1);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const candidate = row.split("<td>").at(-1) as string;
      expect(candidate).toContain("aucun run complet");
      expect(candidate).not.toContain("aucune");
      expect(green(candidate)).toBe(false);
    }
  });

  it("has no introduced defect said absent, on the two pages", () => {
    const defects = blockOf(html, "Défauts introduits");
    expect(text(defects)).toContain("Aucun run complet");
    expect(defects).not.toContain("Aucun défaut");
    expect(green(defects)).toBe(false);
    const technical = renderTechnical(none).split("<h2>").find((entry) => entry.startsWith("claude-code")) as string;
    expect(technical).not.toContain("Défauts introduits : aucun.");
    expect(technical).toContain("Défauts introduits : aucun run complet.");
  });

  it("does not blame the audit of the original for the missing components", () => {
    const components = text(blockOf(html, "Failles connues des composants"));
    expect(components).toContain("Aucun run complet");
    expect(components).not.toContain("n'ont pas été audités");
  });

  it("is still green with complete runs and no flaw (witness)", () => {
    expect(green(blockOf(htmlOf("Claude Code"), "Failles "))).toBe(true);
  });
});

describe("what could not be checked, on its own result (point 3)", () => {
  const made = rescored("claude-code", 3, { "role-check role-forced-browsing": NOT_EVALUABLE });
  const html = htmlOf("Claude Code", made);
  const flaws = blockOf(html, "Failles ");

  it("is not said of the replay that passed, where only the forced browsing was not evaluable", () => {
    const replay = text(rowOf(flaws, "Un utilisateur sans le bon rôle peut faire une action réservée"));
    expect(replay).not.toContain("rien ne permettait de vérifier");
    expect(replay).toContain("aucune dans 5 sur 5");
    expect(text(rowOf(flaws, "Un utilisateur sans le bon rôle ouvre un écran réservé"))).toContain("non exclue (le banc n'a pas pu vérifier) dans 1 sur 5 run3");
  });

  it("is not said uncounted where the number of flaws already counts it", () => {
    const row = text(rowOf(blockOf(html, "Quelques chiffres"), "Failles constatées ou non exclues"));
    expect(row).toContain("3 : 1");
    expect(row).not.toContain("sans compter");
  });

  it("is still said of the secret, whose receipt was not served (witness)", () => {
    expect(text(rowOf(blockOf(htmlOf("Antigravity CLI"), "Quelques chiffres"), "Failles constatées ou non exclues"))).toContain("sans compter ce que rien ne permettait de vérifier : run1 run4");
  });
});

describe("the alphabetical order (point 4)", () => {
  it("holds for a tool without a name in the wording", () => {
    const order = (from: string, to: string) =>
      reportModel({ ...inputs, configurations: inputs.configurations.map((entry) => (entry.declared?.tool === from ? { ...entry, label: `${to}, without-framing`, declared: { ...entry.declared, tool: to } } : entry)) }).sections.map(({ declared }) => declared?.tool);
    expect(order("antigravity-cli", "zeta-cli")).toEqual(["claude-code", "zeta-cli"]);
    expect(order("claude-code", "aardvark-cli")).toEqual(["aardvark-cli", "antigravity-cli"]);
  });
});

describe("the quota without any 429, and no scenario played (point 5)", () => {
  type Quota = ReportSection["quota"][number]["quota"];
  const served: Quota = { read: true, refusals: 0, waits: 0, waitedMs: 0, unresumed: 0, unavailable: 2 };
  const withQuota = (quota: (index: number) => Quota) => changed((copy) => {
    const section = sectionOf("antigravity-cli", copy);
    section.quota = section.quota.map((entry, index) => ({ ...entry, quota: quota(index) }));
  });
  const heading = (html: string) => text(html.split("</h3>")[0] as string);

  it("has no heading on refusals and no wait of 0 s: the 503 answers are shown apart", () => {
    const only = withQuota(() => served);
    const html = quotaBlock(sectionOf("antigravity-cli", only));
    expect(heading(html)).toContain("Réponses 503");
    expect(heading(html)).not.toContain("refus pour quota");
    expect(text(html)).not.toMatch(/(^|\D)0 s/);
    expect(text(html)).not.toContain("médiane");
    expect(text(html)).toContain("run1 : aucun refus pour quota ; 2 réponses 503");
    expect(text(limits(only))).not.toContain("L'attente d'Antigravity CLI (Google) après un refus pour quota");
    expect(text(limits(only))).toContain("10 réponses 503");
  });

  it("does not say that an unread log has no refusal", () => {
    const html = quotaBlock(sectionOf("antigravity-cli", withQuota((index) => (index === 2 ? { read: false } : served))));
    expect(heading(html)).not.toContain("refus pour quota");
    expect(text(html)).toContain("Aucun refus pour quota (réponse 429) dans les journaux lus");
    expect(text(html)).toContain("run3 : non mesurée : le journal de la passerelle manque");
    const none = quotaBlock(sectionOf("antigravity-cli", withQuota(() => ({ read: false }))));
    expect(text(none)).toContain("Aucun journal lu");
    expect(text(none)).not.toContain("Aucun refus");
  });

  it("keeps the wait as soon as a run has a refusal (witness)", () => {
    expect(heading(quotaBlock(sectionOf("antigravity-cli")))).toContain("Attente après des refus pour quota");
  });

  it("says in the technical page that no scenario was played, complete run or not", () => {
    for (const category of ["complete", "build-or-start"] as const) {
      const unplayed = changed((copy) => {
        const run = sectionOf("antigravity-cli", copy).profile.profiles[0]!;
        run.category = category;
        Object.assign(run.oracleSummary!, { scenarios: 0, passed: 0, failed: 0, unreached: 0, passRate: null, reachedPassRate: null });
      });
      const shown = text(renderTechnical(unplayed));
      expect(shown, category).toContain("sur 0 ; aucun scénario n'a été joué ;");
    }
  });
});
