// `migrabench report` (#203) : les pages versionnées sous site/ sont celles
// que le générateur produit depuis les seuls fichiers versionnés, une
// campagne de démonstration est annoncée en tête des deux pages, et rien ne
// se charge à leur ouverture.
//
// Entrées : les vrais fichiers versionnés (report/report.json, la campagne
// 20261203-25755f0, ses cinq mesures comptées, la mesure Maven du legacy, la
// démonstration du candidat d'essai et ses cinq mesures, exécutions
// 47001873716 à 47002499541) ; aucune fixture écrite à la main.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { BLOCKING, CRITERIA } from "../../score/criteria.ts";
import { TRAPS } from "../../score/traps.ts";
import { existingPages, generatePages, SITE } from "../../report/generate.ts";
import { escapeHtml, externalResources, formatNumber, formatPercent, renderGuide } from "../../report/html.ts";
import { loadReportInputs } from "../../report/load.ts";
import { type ReportModel, reportModel } from "../../report/model.ts";
import { rangeOf, renderPublic } from "../../report/public.ts";
import { renderTechnical } from "../../report/technical.ts";
import { BLOCKING_WORDING, CRITERION_WORDING, LIGHTHOUSE_WORDING, TRAP_WORDING } from "../../report/wording.ts";

const pages = generatePages(ROOT);
const model = reportModel(loadReportInputs(ROOT));
const BANNER = "Campagne de démonstration : mesures de diagnostic, aucune conclusion.";

describe("the versioned pages", () => {
  it("are exactly the pages the generator produces: no number is written by hand", () => {
    expect(existingPages(ROOT)).toEqual([...pages.keys()].toSorted());
    for (const [path, text] of pages) expect(readFileSync(join(ROOT, path), "utf8"), `${path} differs: run npm run migrabench -- report`).toBe(text);
  });

  it("are the technical page and the public page", () => {
    expect([...pages.keys()].toSorted()).toEqual([`${SITE}/public.html`, `${SITE}/technical.html`]);
  });

  it.each([...pages.keys()])("%s loads nothing when opened: no script, style sheet, image or frame", (path) => {
    const text = pages.get(path) as string;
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

  it("shows the hypothesis verdict as refused: demonstration campaign, the refusal of score/hypothesis.ts", () => {
    expect(model.hypothesis.status).toBe("refused-demonstration");
    expect(pages.get(`${SITE}/public.html`)).toContain("refusé : campagne de démonstration");
    expect(pages.get(`${SITE}/technical.html`)).toContain("Verdict : refusé : campagne de démonstration.");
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
      expect(text).toContain("refusé");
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
    const texts = [...Object.values(CRITERION_WORDING).flatMap(({ name, question }) => [name, question]), ...Object.values(TRAP_WORDING).flatMap(({ name, explanation }) => [name, explanation]), ...Object.values(BLOCKING_WORDING)];
    // Seule l'échelle de la note Lighthouse (de 0 à 1) porte des chiffres.
    texts.push(...Object.entries(LIGHTHOUSE_WORDING).flatMap(([metric, { name }]) => (metric === "score" ? [] : [name])));
    expect(texts.filter((text) => /\d/.test(text))).toEqual([]);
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

describe("the page helpers", () => {
  it("escape HTML", () => {
    expect(escapeHtml(`<img src=x onerror="a">&'`)).toBe("&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;");
  });

  it("write numbers the French way, from the value", () => {
    expect(formatNumber(168.64055, 2)).toBe("168,64");
    expect(formatNumber(1)).toBe("1");
    expect(formatNumber(-0.5)).toBe("−0,5");
    expect(formatNumber(Infinity)).toBe("+∞");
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
