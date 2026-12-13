// `migrabench report` (#203) : les pages versionnées sous site/ sont celles
// que le générateur produit depuis les seuls fichiers versionnés, une
// campagne de démonstration est annoncée en tête des deux pages, et rien ne
// se charge à leur ouverture.
//
// Entrées : les vrais fichiers versionnés (report/report.json et la campagne
// AS-IS pour les pages versionnées ; tests/report/demonstration.ts, la campagne
// 20261203-25755f0, ses cinq mesures comptées, la mesure Maven du legacy, la
// démonstration du candidat d'essai et ses cinq mesures, exécutions
// 47001873716 à 47002499541) ; aucune fixture écrite à la main.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { BLOCKING, CRITERIA } from "../../score/criteria.ts";
import { TRAPS } from "../../score/traps.ts";
import { existingPages, generatePages, SITE } from "../../report/generate.ts";
import { escapeHtml, externalResources, formatDollars, formatNumber, formatPercent, renderGuide } from "../../report/html.ts";
import { gitShow } from "../../report/load.ts";
import { type ReportModel, reportModel } from "../../report/model.ts";
import { frenchDate, rangeOf, renderPublic } from "../../report/public.ts";
import { renderTechnical } from "../../report/technical.ts";
import { COST_KEYS } from "../../score/cost.ts";
import { ASPECTS, aspectOf, AUDIT_CATEGORY_WORDING, BLOCKING_WORDING, COST_REASON_WORDING, COST_WORDING, CRITERION_WORDING, LIGHTHOUSE_WORDING, TOOL_WORDING, TRAP_WORDING } from "../../report/wording.ts";
import { CRITERIA_TABLE, filedEntries } from "../../score/criteria.ts";
import { checkCalibrationRuns } from "../../score/calibration-runs.ts";
import { demonstrationInputs } from "./demonstration.ts";
import { CALIBRATION, campaignCalibration, INPUTS_DIGEST } from "../score/calibration-run-fixtures.ts";

// Les pages versionnées (campagne AS-IS, #239), et celles de la démonstration.
const versioned = generatePages(ROOT);
const model = reportModel(demonstrationInputs());
// Les deux pages du rapport seulement : le guide cite la campagne AS-IS, et
// refuse celle de la démonstration (#241, tests/report/guide.test.ts).
const pages = new Map([
  [`${SITE}/technical.html`, renderTechnical(model)],
  [`${SITE}/public.html`, renderPublic(model)],
]);
const BANNER = "Campagne de démonstration : mesures de diagnostic, aucune conclusion.";

describe("the versioned pages", () => {
  it("are exactly the pages the generator produces: no number is written by hand", () => {
    expect(existingPages(ROOT)).toEqual([...versioned.keys()].toSorted());
    for (const [path, text] of versioned) expect(readFileSync(join(ROOT, path), "utf8"), `${path} differs: run npm run migrabench -- report`).toBe(text);
  });

  it("are the home page, the technical page, the public page and the two parts of the guide (#241)", () => {
    expect([...versioned.keys()].toSorted()).toEqual([`${SITE}/guide/migrer.html`, `${SITE}/guide/verifier.html`, `${SITE}/index.html`, `${SITE}/public.html`, `${SITE}/technical.html`]);
  });

  it.each([...versioned.keys()])("%s loads nothing when opened: no script, style sheet, image or frame", (path) => {
    const text = versioned.get(path) as string;
    expect(externalResources(text)).toEqual([]);
    expect(text).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`);
  });
});

describe("the demonstration campaign 20261203-25755f0", () => {
  it("is announced at the head of both pages, right after the title", () => {
    for (const path of [`${SITE}/public.html`, `${SITE}/technical.html`]) {
      const text = pages.get(path) as string;
      const body = text.slice(text.indexOf("<main>"));
      expect(body.indexOf(BANNER), path).toBeGreaterThan(body.indexOf("</h1>"));
      expect(body.indexOf(BANNER), path).toBeLessThan(body.indexOf("<h2>"));
    }
  });

  it("shows no verdict of the hypothesis on a demonstration campaign, the refusal of score/hypothesis.ts, never « refusé »", () => {
    expect(model.hypothesis.status).toBe("refused-demonstration");
    expect(pages.get(`${SITE}/public.html`)).toContain("Pas de verdict : campagne de démonstration.");
    expect(pages.get(`${SITE}/technical.html`)).toContain("Pas de verdict : campagne de démonstration.");
    for (const text of pages.values()) expect(text).not.toContain("refusé");
  });

  it("shows a refusal for a configuration without run apart, never « non tranchée » (#233, F1)", () => {
    const refused: ReportModel = { ...model, hypothesis: { status: "refused-no-run", message: "Configuration x has no run in N" } };
    expect(renderTechnical(refused)).toContain("Pas de verdict : configuration sans run.");
    expect(renderPublic(refused)).toContain("Pas de verdict : une configuration comparée n'a aucun run.");
    expect(renderPublic(refused)).not.toContain("non tranchée");
  });

  it("names the tool that produced the trial candidate and its date, from its journal", () => {
    expect(model.sections[0]!.producedBy).toMatchObject({ tool: "claude-code", startedAt: "2026-11-26T15:45:46.874Z" });
    expect(pages.get(`${SITE}/public.html`)).toContain(escapeHtml("Le candidat d'essai claude-code-20261126, produit par Claude Code (Anthropic) le 26/11/2026, a été mesuré 5 fois"));
  });

  it("puts the bench commit and the declaration in a traceability section at the bottom of the public page", () => {
    const text = pages.get(`${SITE}/public.html`) as string;
    const traceability = text.indexOf("<h2>Traçabilité</h2>");
    expect(traceability).toBeGreaterThan(text.indexOf("<h2>Lexique</h2>"));
    expect(text.indexOf(`/commit/${model.benchCommit}`)).toBeGreaterThan(traceability);
  });

  it("compares the five measures of the trial candidate with the five references of the legacy", () => {
    expect(model.demonstration).toBe(true);
    expect(model.campaign.references).toHaveLength(5);
    expect(model.sections.map(({ kind, measures }) => [kind, measures.length])).toEqual([["demonstration", 5]]);
    // Chaque mesure citée a son ancre dans la page technique, et la page
    // publique ne renvoie qu'à des ancres qui existent.
    const technical = pages.get(`${SITE}/technical.html`) as string;
    const ids = [...model.campaign.references, ...model.sections.flatMap(({ measures }) => measures)].map(({ measureId }) => measureId);
    for (const id of ids) expect(technical).toContain(`id="mesure-${id}"`);
    const targets = [...(pages.get(`${SITE}/public.html`) as string).matchAll(/technical\.html#(mesure-[^"]+)"/g)].map((match) => match[1]);
    expect(targets.length).toBeGreaterThan(0);
    for (const target of new Set(targets)) expect(technical).toContain(`id="${target}"`);
  });

  it("carries the bench commit and the commit of the declaration of the main indicators on the public page", () => {
    const text = pages.get(`${SITE}/public.html`) as string;
    expect(model.benchCommit).toBe("25755f03b833dc2754c5ad3fb75bbafac6d41ec3");
    expect(text).toContain(`/commit/${model.benchCommit}`);
    expect(text).toContain(`/commit/${model.declaration.commit}`);
    expect(model.declaration.file).toBe("score/hypothesis.json");
  });
});

describe("the pages follow the model", () => {
  // Témoins : changer le modèle change la page ; une page ne garde aucune
  // valeur qui ne vient pas de lui.
  it("drops the banner and the refusal outside a demonstration", () => {
    const counted: ReportModel = { ...model, demonstration: false, hypothesis: { status: "refused", message: "The hypothesis needs configurations" } };
    for (const text of [renderPublic(counted), renderTechnical(counted)]) {
      expect(text).not.toContain(BANNER);
      expect(text).not.toContain("campagne de démonstration");
      expect(text).toContain("Pas de verdict");
    }
  });

  it("shows the oracle pass rate of the model, run by run", () => {
    const indicator = model.sections[0]!.profile.indicators["oracle-pass-rate"];
    const lowered = structuredClone(model);
    lowered.sections[0]!.profile.indicators["oracle-pass-rate"] = { ...indicator, runs: indicator.runs.map((run, index) => (index === 0 ? { ...run, value: 0.42 } : run)), min: 0.42 };
    expect(renderPublic(model)).not.toContain("42 %");
    expect(renderPublic(lowered)).toContain("42 %");
  });
});

describe("the plain wording of the public page", () => {
  it("has a text for every criterion, every trap of score/traps.json and every blocking result", () => {
    expect(Object.keys(CRITERION_WORDING).toSorted()).toEqual([...CRITERIA].toSorted());
    expect(Object.keys(TRAP_WORDING).toSorted()).toEqual(TRAPS.traps.map(({ id }) => id).toSorted());
    expect(Object.keys(BLOCKING_WORDING).toSorted()).toEqual([...BLOCKING].toSorted());
  });

  it("holds no figure: every number comes from the model", () => {
    const texts = [
      ...Object.values(CRITERION_WORDING).flatMap(({ name, question }) => [name, question]),
      ...Object.values(TRAP_WORDING).flatMap(({ name, explanation, missed }) => [name, explanation, missed]),
      ...Object.values(BLOCKING_WORDING),
      ...ASPECTS.flatMap(({ name, texts: phrases }) => [name, ...Object.values(phrases ?? {})]),
      ...Object.values(AUDIT_CATEGORY_WORDING),
      ...Object.values(TOOL_WORDING),
      ...Object.values(COST_WORDING),
      ...Object.values(COST_REASON_WORDING),
    ];
    // Seule l'échelle de la note de performance (sur 100) porte des chiffres.
    texts.push(...Object.values(LIGHTHOUSE_WORDING).map(({ name }) => name));
    expect(texts.filter((text) => /\d/.test(text))).toEqual([]);
  });
});

describe("the cells of the comparison table (reading of Karim)", () => {
  const text = pages.get(`${SITE}/public.html`) as string;

  it("puts every result of the criteria table and the scenarios in a part of its criterion", () => {
    for (const [key, { criterion }] of filedEntries(CRITERIA_TABLE)) {
      if (criterion === "run") continue;
      expect(aspectOf(key)?.criterion, key).toBe(criterion);
    }
    expect(aspectOf("scenario")?.criterion).toBe("fidelity");
  });

  it("says the speed and the code weight apart, as « Quelques chiffres » does (point 2)", () => {
    expect(model.sections[0]!.profile.lighthouse?.lcp.comparison).toBe("better");
    expect(text).toContain(escapeHtml("vitesse d'affichage : plus rapide que l'original"));
    expect(text).toContain("poids du code : pas de comparaison possible");
  });

  it("says in plain words where fidelity is better: same use, and a text shown where the original ran it (point 3)", () => {
    expect(text).toContain(escapeHtml("identique à l'original pour l'usage"));
    expect(text).toContain(escapeHtml("affiche correctement un texte que l'original exécutait"));
  });

  it("adds the missed trap of a criterion that is better (point 8), and drops it once the trap is fixed (witness)", () => {
    expect(text).toContain(", mais les tableaux de mise en page restent");
    const fixed = structuredClone(model);
    const tables = fixed.sections[0]!.profile.traps.find(({ trap }) => trap === "layout-tables")!;
    tables.fixedOrKept = [...tables.notFixedOrLost];
    tables.notFixedOrLost = [];
    expect(renderPublic(fixed)).not.toContain("mais les tableaux de mise en page restent");
  });

  it("compares the known flaws of the components, by severity, with the dates of both databases (point 4)", () => {
    expect(text).toContain("Failles connues des composants");
    expect(text).toMatch(/gravité élevée<\/th><td>7 /);
    expect(text).toContain("Bases d'avis relevées le 02/12/2026 pour l'original et le 01/12/2026 pour le candidat. ");
    expect(text).toContain("<strong>Attention :</strong>");
  });

  it("warns about the database dates only when score says they differ (witness)", () => {
    const sameDay = structuredClone(model);
    for (const run of sameDay.sections[0]!.profile.profiles) for (const line of run.criteria!.security.results) if ("audit" in line) delete line.audit.databaseDates;
    const page = renderPublic(sameDay);
    expect(page).toContain("Bases d'avis relevées le 02/12/2026");
    expect(page).not.toContain("<strong>Attention :</strong>");
  });

  it("says there is no comparison of the components without an audit of the legacy (witness)", () => {
    const { legacyAudit: _, ...campaign } = model.campaign;
    expect(renderPublic({ ...model, campaign })).toContain("Pas de comparaison possible</span> : les composants de l'original n'ont pas été audités");
  });

  it("gives each state of a part with its runs when the runs differ (witness)", () => {
    const split = structuredClone(model);
    const run = split.sections[0]!.profile.profiles[1]!;
    for (const line of run.criteria!.accessibility.results) if (!("scenario" in line) && line.name.startsWith("tables-")) line.comparison = "worse";
    const page = renderPublic(split);
    expect(page).toContain(escapeHtml("tableaux de mise en page : moins bien que l'original dans 1 sur 5"));
    expect(page).toContain(escapeHtml("tableaux de mise en page : comme l'original dans 4 sur 5"));
  });

  it("follows the speed readings that « Quelques chiffres » shows (witness)", () => {
    const equal = structuredClone(model);
    equal.sections[0]!.profile.lighthouse!.lcp.comparison = "equal";
    expect(renderPublic(equal)).toContain(escapeHtml("vitesse d'affichage : aussi rapide que l'original"));
  });

  it("has a name for every tool of the report and every audit category", () => {
    const report = JSON.parse(readFileSync(join(ROOT, "report/report.json"), "utf8")) as { demonstrations: string[] };
    for (const path of report.demonstrations) {
      const { tool } = JSON.parse(readFileSync(join(ROOT, path), "utf8")) as { tool: string };
      expect(TOOL_WORDING[tool], tool).toBeDefined();
    }
    for (const name of Object.keys(CRITERIA_TABLE["audit"]!)) expect(AUDIT_CATEGORY_WORDING[name], name).toBeDefined();
  });

  it("shows the performance score out of 100, and names Lighthouse in the lexicon only (point 7)", () => {
    expect(text).toContain("100 sur 100");
    const body = text.slice(0, text.indexOf("<h2>Lexique</h2>"));
    expect(body).not.toContain("Lighthouse");
    expect(body).not.toContain("plus grand élément");
  });
});

// Coût (#225) : relevé dans provenance/session.jsonl du candidat d'essai au
// commit du banc de la campagne, et corrections dans son historique Git ; les
// valeurs attendues sont celles de PROVENANCE.md (#126).
describe("the cost on the pages (#225)", () => {
  const text = pages.get(`${SITE}/public.html`) as string;
  const cell = () => text.slice(text.indexOf('<th scope="row">Coût</th>'), text.indexOf("</table>", text.indexOf('<th scope="row">Coût</th>')));
  const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#39;/g, "'").replace(/\u202f/g, " ").replace(/\s+/g, " ");

  it("comes from the journal of the trial candidate and its Git history, for one launch of the agent", () => {
    const { cost } = model.sections[0]!.profile;
    expect(cost.runs).toHaveLength(1);
    expect(cost.runs[0]!.cost).toMatchObject({
      tool: "claude-code",
      journal: { path: "fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl", digest: "sha256:a19dc7eb172e52fd91a9c5c5f9cb0807a2f5234d309aac8a9bd47d431c74aee3" },
      values: { durationMs: 332462, outputTokens: 49399, declaredCostUsd: 0.9500074000000001, humanCorrections: 0 },
      corrections: [],
      notMeasured: [],
    });
  });

  it("takes the place of « pas encore mesuré par le banc » in the public page", () => {
    expect(text).not.toContain("pas encore mesuré par le banc");
    const shown = plain(cell());
    expect(shown).toContain("5 min 32 s");
    expect(shown).toContain("1 230 614");
    expect(shown).toContain("49 399");
    expect(shown).toContain("0,95 dollar américain");
    expect(shown).toContain("un seul lancement de l'agent");
    expect(cell()).toContain('class="runs"');
  });

  it("is in the technical page, with its journal and its digest", () => {
    const technical = pages.get(`${SITE}/technical.html`) as string;
    expect(technical).toContain("sha256:a19dc7eb172e52fd91a9c5c5f9cb0807a2f5234d309aac8a9bd47d431c74aee3");
    expect(technical).toContain("<code>durationMs</code>");
    expect(technical).toContain("332462");
  });

  it("says a value is not measured, with its reason, never 0 (witness)", () => {
    const silent = structuredClone(model);
    const { profile } = silent.sections[0]!;
    profile.cost.runs[0]!.cost = { tool: "codex-cli", values: {}, notMeasured: ["unknown-format"] };
    profile.cost.lines = profile.cost.lines.map(({ key, runs }) => ({ key, runs, measured: 0 }));
    const page = renderPublic(silent);
    const shown = plain(page.slice(page.indexOf('<th scope="row">Coût</th>'), page.indexOf("</table>", page.indexOf('<th scope="row">Coût</th>'))));
    expect(shown).toContain("non mesuré");
    expect(shown).toContain(COST_REASON_WORDING["unknown-format"]);
    expect(shown).not.toContain("min ");
  });

  it("has a text for every value and every reason", () => {
    expect(Object.keys(COST_WORDING).toSorted()).toEqual([...COST_KEYS].toSorted());
  });
});

describe("the legacy column of the public page", () => {
  it("takes audit/malicious from the Maven audit of the legacy, not from the Node relay of the references", () => {
    const text = renderPublic(model);
    expect(model.campaign.legacyAudit?.malicious).toBe(0);
    expect(text).toContain("audit des dépendances Java de l'original");
    const malicious = structuredClone(model);
    malicious.campaign.legacyAudit!.malicious = 2;
    expect(renderPublic(malicious)).toContain("2 avis malveillants");
    const { legacyAudit: _, ...withoutAudit } = model.campaign;
    expect(renderPublic({ ...model, campaign: withoutAudit })).toContain("dépendances de l'original non auditées");
  });

  it("gives the range from the smallest to the largest value, in any order", () => {
    expect(rangeOf([3, 4, 3], String)).toBe("de 3 à 4");
    expect(rangeOf([4, 2, 3], String)).toBe("de 2 à 4");
    expect(rangeOf([1, 1], String)).toBe("1");
  });

  it("does not show the English message of a refusal to a non-technical reader", () => {
    const refused: ReportModel = { ...model, demonstration: false, hypothesis: { status: "refused", message: "The hypothesis needs configurations" } };
    expect(renderPublic(refused)).not.toContain("The hypothesis needs configurations");
    expect(renderTechnical(refused)).toContain("The hypothesis needs configurations");
  });
});

describe("the findings of the review of #225", () => {
  // Un journal d'agent dépasse vite la limite par défaut d'execFileSync (1 Mio).
  it("reads a committed file of more than 1 MiB", () => {
    const repo = mkdtempSync(join(tmpdir(), "migrabench-journal-"));
    try {
      const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=bench", "-c", "user.email=bench@example.invalid", ...args], { encoding: "utf8" });
      git("init", "--quiet");
      const big = "x".repeat(3 * 1024 * 1024);
      writeFileSync(join(repo, "session.jsonl"), big);
      git("add", "session.jsonl");
      git("commit", "--quiet", "-m", "journal");
      expect(gitShow(repo, "HEAD", "session.jsonl").length).toBe(big.length);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("writes the declared cost in dollars, never rounding a cost to nothing", () => {
    expect(formatDollars(0.9500074)).toBe("0,95 dollar américain");
    expect(formatDollars(12.5)).toBe("12,5 dollars américains");
    expect(formatDollars(0.004)).toBe("moins de 0,01 dollar américain");
    expect(formatDollars(0)).toBe("0 dollar américain");
  });

  it("links the journal at the bench commit, where it was read", () => {
    const path = model.sections[0]!.profile.cost.runs[0]!.cost.journal!.path;
    expect(pages.get(`${SITE}/technical.html`)).toContain(`/blob/${model.benchCommit}/${path}`);
  });
});

describe("the page helpers", () => {
  it("write a date the French way, on its UTC day", () => {
    expect(frenchDate("2026-11-26T15:45:46.874Z")).toBe("26/11/2026");
  });

  it("escape HTML", () => {
    expect(escapeHtml(`<img src=x onerror="a">&'`)).toBe("&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;");
  });

  it("write numbers the French way, from the value", () => {
    expect(formatNumber(168.64055, 2)).toBe("168,64");
    expect(formatNumber(1)).toBe("1");
    expect(formatNumber(-0.5)).toBe("−0,5");
    expect(formatNumber(Infinity)).toBe("non mesuré");
    expect(formatPercent(0.9737)).toBe("97 %");
  });

  it("find every resource a page would load, and nothing in a self-contained page", () => {
    const witness = '<link rel="stylesheet" href="https://example.invalid/a.css"><script>1</script><img src="x.png"><style>body{background:url(x.png)}@import "y.css";</style><a href="https://example.invalid">lien</a>';
    expect(externalResources(witness)).toEqual(["<script", "<link", "<img", "src=", "url(", "@import"]);
    expect(externalResources('<a href="https://example.invalid">lien</a><style>p{color:red}</style>')).toEqual([]);
  });

  it("render the guide from its Markdown (docs/guide/, milestone 6 bis), escaped", () => {
    const { title, html } = renderGuide("# Lire le rapport\n\nUn **piège** est voulu, voir [le lexique](lexique.md) et `PROTOCOL.md`.\n\n- un\n- <b>deux</b>", "guide");
    expect(title).toBe("Lire le rapport");
    expect(html).toBe(
      '<h1>Lire le rapport</h1>\n<p>Un <strong>piège</strong> est voulu, voir <a href="lexique.html">le lexique</a> et <code>PROTOCOL.md</code>.</p>\n<ul>\n<li>un</li>\n<li>&lt;b&gt;deux&lt;/b&gt;</li>\n</ul>',
    );
    expect(externalResources(html)).toEqual([]);
  });
});

// Les exécutions d'étalonnage d'une campagne `campaign/2` (#249). La seule
// campagne versionnée est une démonstration `campaign/1`, qui n'en porte pas :
// le modèle réel les reçoit de la fenêtre de vraies exécutions.
describe("the calibration runs on the technical page", () => {
  const { declaration, inputs } = campaignCalibration();
  // Ce que rend la règle sur la fenêtre de vraies exécutions.
  const checked = checkCalibrationRuns({ declared: declaration, snapshot: inputs.snapshot, calibration: { ...CALIBRATION, text: inputs.calibrationText }, inputsDigest: INPUTS_DIGEST, fixes: [], admittedFixes: [], facts: inputs.facts });
  const text = renderTechnical({ ...model, campaign: { ...model.campaign, calibrationRuns: checked } } satisfies ReportModel);

  it("are absent for a campaign that lists none", () => {
    expect(pages.get(`${SITE}/technical.html`)).not.toContain("Exécutions d'étalonnage");
  });

  it("list every attempt with its status and reason, and count the unsuccessful ones", () => {
    expect(text).toContain("Exécutions d'étalonnage");
    expect(text).toContain("2 tentatives depuis le gel des critères, dont 0 sans succès");
    expect(text).toContain("47165507838");
    expect(text).toContain("not the first successful attempt on main");
    expect(text).toContain("retenue");
  });

  it("say that after 90 days the check rests on the versioned snapshot, made by a CI run", () => {
    expect(text).toContain("90 jours");
    expect(text).toContain("s&#39;appuie sur le relevé versionné");
    expect(text).toContain(declaration.snapshot.file);
    expect(text).toContain(checked.snapshot.producedBy.runId);
    expect(text).toContain("04/12/2026");
  });
});
