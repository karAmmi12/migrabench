// Relecture de la PR #301 (#240, demande de Karim du 12/12) : chaque point de
// la relecture a son test, sur la vraie campagne AS-IS, ou sur elle modifiée en
// mémoire quand elle ne montre pas le cas.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { formatNumber } from "../../report/html.ts";
import { loadReportInputs, measureEvidence } from "../../report/load.ts";
import { type ReportModel, type ReportSection, reportModel } from "../../report/model.ts";
import { limits, notCompared, quotaBlock, renderPublic, scenarioSentence } from "../../report/public.ts";
import { renderTechnical } from "../../report/technical.ts";
import { notEvaluableRuns, uncheckedTrapRuns } from "../../report/unchecked.ts";
import { scenarioLabel } from "../../report/wording.ts";
import { ScoreError } from "../../score/input.ts";
import { TRAPS } from "../../score/traps.ts";
import { ROOT } from "../../shared/root.ts";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
const model = reportModel(loadReportInputs(ROOT));
const page = renderPublic(model);
const technical = renderTechnical(model);
const sectionOf = (tool: string, from: ReportModel = model) => from.sections.find(({ declared }) => declared?.tool === tool) as ReportSection;
const antigravity = sectionOf("antigravity-cli");
const claude = sectionOf("claude-code");
const runs = (section: ReportSection, ...numbers: number[]) => numbers.map((n) => section.measures[n - 1]?.measureId as string);
const htmlOf = (name: string, from = page) => from.split("<h2>").find((part) => part.startsWith(name)) as string;
const blockOf = (html: string, title: string) => html.split("<h3>").find((part) => part.startsWith(title)) ?? "";
const rowOf = (html: string, name: string) => html.split("<tr>").find((part) => part.startsWith(`<th scope="row">${name}`))?.split("</tr>")[0] ?? "";
const changed = (change: (copy: ReportModel) => void): ReportModel => {
  const copy = structuredClone(model);
  change(copy);
  return copy;
};
// Sans faille, et sans piège laissé sans vérification hors du secret : une porte
// non évaluable est « non exclue » dans le score, jamais ni l'un ni l'autre.
const withoutFlaws = (section: ReportSection) => {
  for (const line of section.profile.blocking) Object.assign(line, { found: [], notExcluded: [] });
  for (const line of section.profile.profiles.flatMap(({ traps }) => traps ?? [])) {
    if (line.trap === SECRET || line.family !== "to-fix") continue;
    Object.assign(line, { state: "fixed", causes: [] });
    delete line.notEvaluable;
  }
};
const A = htmlOf("Antigravity CLI");
const C = htmlOf("Claude Code");
const SECRET = "secret-in-scriptlet";

describe("a check whose proof was not served (blocking point 1)", () => {
  it("is not checked whatever its outcome: the receipt of run 04 failed, the one of run 01 was not reached", () => {
    const causes = [1, 4].map((n) => antigravity.profile.profiles[n - 1]?.traps?.find(({ trap }) => trap === SECRET)?.causes.map(({ outcome, reason }) => `${outcome} ${reason}`));
    expect(causes).toEqual([["unreached receipt-not-served", "unreached receipt-not-served"], ["failed receipt-not-served", "failed receipt-not-served"]]);
    expect(uncheckedTrapRuns(antigravity, SECRET)).toEqual(runs(antigravity, 1, 4));
  });

  it("is the same list in the criteria, the flaws and the traps", () => {
    const line = antigravity.profile.traps.find(({ trap }) => trap === SECRET)!;
    expect(line.notEvaluable).toEqual(runs(antigravity, 1, 4));
    expect(text(rowOf(blockOf(A, "Tableau comparatif"), "Sécurité"))).toMatch(/secret du serveur : non vérifié dans 2 sur 5 run1 run4/);
    expect(text(rowOf(blockOf(A, "Tableau comparatif"), "Sécurité"))).not.toContain("secret du serveur : mieux que l'original");
    expect(text(rowOf(blockOf(A, "Failles"), "Un secret du serveur"))).toContain("rien ne permettait de vérifier dans 2 sur 5 run1 run4");
    expect(text(rowOf(blockOf(A, "Pièges"), "Secret du serveur"))).toContain("dont 2 que le banc n'a pas pu vérifier run1 run4");
  });

  it("follows the score for every trap to fix of every run", () => {
    for (const section of model.sections)
      for (const { id } of TRAPS.traps.filter(({ family }) => family === "to-fix")) expect(uncheckedTrapRuns(section, id), `${section.label} ${id}`).toEqual(section.profile.traps.find(({ trap }) => trap === id)?.notEvaluable);
  });

  it("adds to the runs of the score the traps to preserve that were never reached, each run once", () => {
    const keyboard = antigravity.profile.traps.find(({ trap }) => trap === "keyboard-focus-tab-order")!;
    expect(keyboard.notEvaluable).toEqual([]);
    expect(notEvaluableRuns(antigravity, keyboard)).toEqual(runs(antigravity, 1));
    expect(notEvaluableRuns(antigravity, antigravity.profile.traps.find(({ trap }) => trap === SECRET)!)).toEqual(runs(antigravity, 1, 4));
    expect(notEvaluableRuns(claude, claude.profile.traps.find(({ trap }) => trap === "layout-tables")!)).toEqual([]);
  });
});

describe("the head of the flaws (blocking point 2)", () => {
  const GREEN = "Aucune faille constatée ni laissée sans vérification";

  it("is green only when nothing was left unchecked", () => {
    expect(blockOf(C, "Failles")).toContain(`<span class="good">${GREEN}`);
    // Runs 01 et 04 : le secret.
    const blind = renderPublic(changed((copy) => withoutFlaws(sectionOf("antigravity-cli", copy))));
    const shown = blockOf(htmlOf("Antigravity CLI", blind), "Failles");
    expect(shown).not.toContain(GREEN);
    expect(text(shown)).toContain("Aucune faille constatée, mais rien ne permettait de vérifier certains points dans 2 sur 5 run1 run4");
  });
});

describe("the security of a run with a flaw (blocking point 3)", () => {
  const green = (html: string) => html.includes('class="good"');

  it("is never green, even where the score says better", () => {
    expect(antigravity.profile.criteria.security.better).toEqual(runs(antigravity, 5));
    const row = rowOf(blockOf(A, "Tableau comparatif"), "Sécurité");
    expect(green(row)).toBe(false);
    expect(text(row)).toContain("au moins une faille constatée, non exclue ou non vérifiée");
  });

  it("stays green for a tool without any flaw (witness)", () => {
    expect(green(rowOf(blockOf(C, "Tableau comparatif"), "Sécurité"))).toBe(true);
  });

  it("is not green for a run that only has an unchecked point", () => {
    const blind = changed((copy) => {
      const section = sectionOf("antigravity-cli", copy);
      withoutFlaws(section);
      section.profile.criteria.security = { ...section.profile.criteria.security, better: runs(section, 1, 2, 3, 4, 5), mixed: [] };
    });
    const row = rowOf(blockOf(htmlOf("Antigravity CLI", renderPublic(blind)), "Tableau comparatif"), "Sécurité");
    const [flawed = "", clean = ""] = row.split("<br>");
    expect(flawed).toContain('class="bad">au moins une faille constatée, non exclue ou non vérifiée</span>');
    expect(green(flawed)).toBe(false);
    expect(text(flawed)).toContain("dans 2 sur 5 run1 run4");
    // Les runs 02, 03 et 05 n'ont plus ni faille ni point non vérifié (témoin).
    expect(green(clean)).toBe(true);
    expect(text(clean)).toContain("dans 3 sur 5 run2 run3 run5");
  });

  it("writes the fall of the advisories apart, in no positive colour", () => {
    expect(text(rowOf(blockOf(A, "Tableau comparatif"), "Sécurité"))).toContain("avis sur les composants, comptés à part des failles : moins que l'original");
    for (const html of [A, C]) expect(green(blockOf(html, "Failles connues des composants"))).toBe(false);
  });
});

describe("the head of each profile of the technical page (blocking point 4)", () => {
  it.each([
    ["claude-code", "Modèle claude-sonnet-5-5, effort high. Accès : Claude Pro. Gamme de prix : 2 $ et 10 $"],
    ["antigravity-cli", "Modèle gemini-3.5-flash-lite, effort high. Accès : Clé d'API Gemini, offre gratuite d'AI Studio"],
  ])("gives the model, the effort, the access and the price range of %s, and says it does not compare", (tool, head) => {
    const shown = text(htmlOf(`${tool}, without-framing`, technical).split("<table>")[0] as string);
    expect(shown).toContain(head);
    expect(shown).toContain("tarif API public");
    expect(shown).toContain("Ce profil ne se compare pas à celui d'un autre outil");
  });
});

describe("the speed (point 5)", () => {
  it("has no good nor bad colour, and says that no gap threshold is set", () => {
    for (const html of [A, C]) {
      for (const name of ["Note de performance", "Temps d&#39;affichage de la page"]) {
        const row = rowOf(blockOf(html, "Quelques chiffres"), name);
        expect(row).toContain("médiane");
        expect(row).not.toMatch(/class="(good|bad)"/);
        expect(text(row)).toContain("aucun seuil d'écart fixé");
      }
      const cell = rowOf(blockOf(html, "Tableau comparatif"), "Performance");
      expect(cell).not.toMatch(/class="(good|bad)"/);
      expect(text(cell)).toContain("aucun seuil d'écart fixé");
    }
  });
});

describe("the order of the tools and what does not compare (point 6)", () => {
  it("is alphabetical, and said so, whatever the order of the report", () => {
    expect(page.indexOf("<h2>Antigravity CLI")).toBeLessThan(page.indexOf("<h2>Claude Code"));
    const inputs = loadReportInputs(ROOT);
    const orders = [inputs.configurations, inputs.configurations.toReversed()].map((configurations) => reportModel({ ...inputs, configurations }).sections.map(({ declared }) => declared?.tool));
    expect(orders).toEqual([["antigravity-cli", "claude-code"], ["antigravity-cli", "claude-code"]]);
    for (const html of [page, technical]) expect(text(html)).toContain("ordre alphabétique, pas un classement");
  });

  it("is in a banner before any figure of the page", () => {
    const body = page.slice(page.indexOf("</h1>") + "</h1>".length);
    const banner = body.indexOf('<div class="banner"');
    // Le texte affiché : l'entité d'une apostrophe (&#39;) n'est pas un chiffre.
    expect(text(body.slice(0, banner))).not.toMatch(/\d/);
    expect(body.slice(banner, body.indexOf("</div>"))).toContain("Ce qui ne se compare pas");
  });
});

describe("the limits (points 7 and 8)", () => {
  const html = limits(model);
  const shown = text(html);

  it.each([
    ["a single small application", "une seule petite application, de trois écrans"],
    ["the number of runs", "5 runs par outil"],
    ["no statistics", "aucune signification statistique"],
    ["a single browser", "un seul navigateur, Chromium"],
    ["the gateway", "La passerelle et le réseau coupé ont pu changer le comportement des outils"],
    ["the author", "écrits avec Claude"],
  ])("say %s", (_name, phrase) => {
    expect(shown).toContain(phrase);
  });

  it("name the runs where the secret of the server could not be checked", () => {
    const item = html.split("<li>").find((entry) => entry.includes("accusé de remise")) ?? "";
    expect(text(item)).toMatch(/Antigravity CLI \(Google\)[^.]* run1 run4/);
    expect(text(item)).not.toContain("Claude Code");
  });

  it("quote the Consumer Terms like the terms of Google, and say what the reserve is about", () => {
    const item = html.split("<li>").find((entry) => entry.includes("consumer-terms")) ?? "";
    expect(item).toContain('href="https://www.anthropic.com/legal/consumer-terms"');
    expect(text(item)).toContain("en vigueur le 08/10/2025, lues le 12/12/2026");
    expect(text(item)).toContain("« will not use our Services for any commercial or business purposes »");
    expect(text(item)).toContain("La réserve porte sur");
  });

  it("say why the types of some runs of Claude Code were not checked, as their measures say", () => {
    const findings = claude.measures.map(({ path }) => {
      const { gates } = JSON.parse(readFileSync(join(ROOT, path, "measure.json"), "utf8")) as { gates: unknown };
      return /"name":"type-check"[^}]*?"outcome":"not-evaluable"[^}]*?pas de tsconfig\.json à la racine/.test(JSON.stringify(gates));
    });
    expect(findings).toEqual([true, true, true, true, false]);
    expect(shown).toMatch(/vérification des types[^.]*Claude Code \(Anthropic\)[^.]* run1 run2 run3 run4/i);
    expect(shown).toContain("tsconfig.json");
  });
});

describe("the price range and the copyable sentences (point 9)", () => {
  it("say beside the range that it is the public API price, not the amount paid", () => {
    for (const html of [A, C]) expect(text(html)).toContain("tarif API public, un repère de catégorie, pas le montant payé");
    expect(text(notCompared(model))).toContain("tarif API public, un repère de catégorie, pas le montant payé");
    for (const [, heading] of A.matchAll(/<h3>(.*?)<\/h3>/g)) expect(text(heading as string)).toContain("tarif API public");
  });

  it.each([["Claude Code", C, "claude-sonnet-5-5"], ["Antigravity CLI", A, "gemini-3.5-flash-lite"]])("name the model in the sentences on the cost and the traps of %s", (_tool, html, name) => {
    expect(text(rowOf(blockOf(html, "Tableau comparatif"), "Coût"))).toContain(`5 lancements de l'agent avec ${name}`);
    expect(text(blockOf(html, "Pièges").split("<table>")[0]?.split("</h3>")[1] as string)).toContain(`avec ${name}`);
  });

  it("name the model in the sentence on the quota", () => {
    expect(text(quotaBlock(antigravity).split("</h3>")[1] as string)).toMatch(/entièrement mesurée, avec gemini-3\.5-flash-lite : de /);
  });
});

describe("the jargon (point 10)", () => {
  it("is glossed: options, codes and English messages", () => {
    const shown = text(limits(model));
    expect(shown).toContain("--dangerously-skip-permissions (« sauter les demandes d'autorisation, à ses risques »)");
    expect(shown).toContain("--permission-mode bypassPermissions (« mode d'autorisation : tout passer »)");
    expect(shown).toContain("429 (« trop de requêtes »)");
    expect(shown).toContain("200 (« réussie »)");
    expect(shown).toContain("503 (service du modèle indisponible)");
    expect(shown).toContain("c'est-à-dire : pas assez de mémoire libre");
    expect(shown).toContain("c'est-à-dire : un réglage que la passerelle ne laisse pas passer");
  });

  it.each(["Run", "Effort", "Cadrage", "Quota", "Non vérifié", "Modèle substitué"])("has « %s » in the lexicon", (word) => {
    expect(htmlOf("Lexique")).toContain(`<dt>${word}</dt>`);
  });

  it("has a readable label before each identifier of a defect", () => {
    const items = blockOf(A, "Défauts introduits").split("<li>").slice(1);
    expect(items.length).toBeGreaterThan(40);
    for (const item of items) expect(item).toMatch(/^[A-ZÉÀ][^<]{8,} \(<code>[^<]+<\/code>\) : dans /);
  });

  it("has a label for every scenario of the campaign", () => {
    const names = model.sections.flatMap(({ profile }) => profile.profiles.flatMap((run) => run.criteria?.fidelity.results.flatMap((line) => ("scenario" in line ? [line.scenario] : [])) ?? []));
    expect(new Set(names).size).toBe(38);
    for (const name of new Set(names)) expect(scenarioLabel(name), name).toBeDefined();
  });
});

describe("what was not played or not read (point 11)", () => {
  it("never says that zero scenario passed", () => {
    const sentence = scenarioSentence({ ...(antigravity.profile.profiles[0]?.oracleSummary as Parameters<typeof scenarioSentence>[0]), scenarios: 0, passed: 0, failed: 0, unreached: 0 });
    expect(sentence).toBe("aucun scénario n'a été joué");
  });

  const withQuota = (change: (quota: ReportSection["quota"]) => ReportSection["quota"]) => changed((copy) => {
    const section = sectionOf("antigravity-cli", copy);
    section.quota = change(section.quota);
  });

  it("writes an unread log as not read, never as 0 answers", () => {
    const one = text(limits(withQuota((quota) => quota.map((entry, index) => (index === 2 ? { ...entry, quota: { read: false } } : entry)))));
    expect(one).toContain("5 réponses 503");
    expect(one).toMatch(/journal non lu : run3/);
    const none = text(limits(withQuota((quota) => quota.map((entry) => ({ ...entry, quota: { read: false } })))));
    expect(none).not.toContain("0 réponse");
    expect(none).toContain("journal non lu : run1 run2 run3 run4 run5");
  });

  it("shows 503 answers without any 429", () => {
    const only = withQuota((quota) => quota.map((entry) => ({ ...entry, quota: { read: true, refusals: 0, waits: 0, waitedMs: 0, unresumed: 0, unavailable: 2 } })));
    expect(text(limits(only))).toContain("10 réponses 503");
    expect(text(quotaBlock(sectionOf("antigravity-cli", only)))).toContain("aucun refus pour quota ; 2 réponses 503");
  });

  // Un vrai relevé, copié de results/counted/ (exécution 48835523347).
  const root = mkdtempSync(join(tmpdir(), "migrabench-evidence-review-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const record = join(ROOT, antigravity.measures[0]?.path as string, "evidence.json");
  const id = runs(antigravity, 1)[0] as string;

  it("refuses a record reached through a symbolic link, dangling or not", () => {
    for (const [name, target] of [["linked", record], ["dangling", join(root, "absent.json")]] as const) {
      mkdirSync(join(root, name));
      symlinkSync(target, join(root, name, "evidence.json"));
      expect(() => measureEvidence(root, name, id), name).toThrow(ScoreError);
    }
  });

  it.each([["null", "null", "is not a JSON object"], ["a list", "[]", "is not a JSON object"], ["a text", '"x"', "is not a JSON object"], ["no JSON", "{ not json", "is not JSON"]])("refuses a record that is %s", (_name, content, message) => {
    const directory = mkdtempSync(join(root, "bad-"));
    writeFileSync(join(directory, "evidence.json"), content);
    expect(() => measureEvidence(directory, ".", id)).toThrow(new ScoreError(`evidence.json ${message}`));
  });

  it("reads a plain record (witness)", () => {
    mkdirSync(join(root, "plain"));
    cpSync(record, join(root, "plain", "evidence.json"));
    expect(measureEvidence(root, "plain", id)).toBeDefined();
  });
});

describe("the causes of run 02 (point 12)", () => {
  it("explain the submission scenarios and a part of the failures, not all", () => {
    expect(text(blockOf(A, "Scénarios d&#39;usage, run par run"))).toContain("Cela explique les scénarios de remise, non atteints, et une partie des échecs, pas tous");
  });
});

describe("the remarks (point 13)", () => {
  it("never shows an infinite median", () => {
    expect(formatNumber(Infinity)).toBe("non mesuré");
    expect(formatNumber(-Infinity)).toBe("non mesuré");
    const infinite = changed((copy) => {
      const lcp = sectionOf("antigravity-cli", copy).profile.lighthouse!.lcp;
      Object.assign(lcp, { median: Infinity, notMeasured: 3, runs: lcp.runs.map((run, index) => (index < 3 ? { measureId: run.measureId } : run)) });
    });
    const shown = text(rowOf(blockOf(htmlOf("Antigravity CLI", renderPublic(infinite)), "Quelques chiffres"), "Temps d&#39;affichage de la page"));
    expect(shown).toContain("médiane : non mesurée (2 runs mesurés sur 5");
    for (const html of [page, technical, renderPublic(infinite), renderTechnical(infinite)]) expect(html).not.toContain("∞");
  });

  it("says in the technical page that the tokens of an interrupted stream are not counted", () => {
    expect(text(technical)).toContain("une réponse interrompue en cours de flux n'est pas comptée");
  });
});

// Revues normes et spec du lot (1e70173).
describe("the reviews of this batch", () => {
  it("says that the quota counts requests or tokens: 47 of the 48 refusals are on tokens", () => {
    const refused = antigravity.profile.profiles.map((_run, index) => readFileSync(join(ROOT, `candidates/antigravity-cli-without-framing/run-0${index + 1}/provenance/tool.log`), "utf8"));
    const matches = (pattern: RegExp) => refused.reduce((total, log) => total + (log.match(pattern)?.length ?? 0), 0);
    expect([matches(/free_tier_input_token_count[^0-9]{0,30}limit: /g), matches(/free_tier_requests[^0-9]{0,30}limit: /g)]).toEqual([47, 1]);
    expect(text(htmlOf("Lexique"))).toContain("Le nombre de requêtes ou de jetons que le fournisseur accepte");
  });

  it("does not say that the durations are measured in two ways: what differs is the quota wait", () => {
    expect(text(technical)).not.toContain("ni les durées ni les jetons ne se mesurent");
    expect(text(technical)).toContain("la durée d'un outil peut comprendre une attente de quota");
  });

  it("does not say that every figure comes from a measure, where the same list gives figures read by hand", () => {
    expect(text(limits(model))).not.toContain("Les chiffres viennent des mesures, pas du texte");
    expect(text(limits(model))).toContain("sauf ceux que cette page dit relevés à la main");
  });

  it("does not count the missing fields of run 02: the sheet reads more of them than the record names", () => {
    const shown = text(blockOf(A, "Scénarios d&#39;usage, run par run"));
    expect(shown).not.toContain("trois informations");
    expect(shown).toContain("attend des informations que le serveur ne lui envoie pas");
  });

  it("defines a substituted model like the glossary: main model, side model or effort", () => {
    const entry = text(htmlOf("Lexique").split("<dt>Modèle substitué</dt>")[1]?.split("</dd>")[0] as string);
    for (const word of ["autre modèle", "modèle annexe", "autre effort"]) expect(entry).toContain(word);
  });

  it("gives no comparison of a median that is not measured", () => {
    const infinite = changed((copy) => {
      const { lcp } = sectionOf("antigravity-cli", copy).profile.lighthouse!;
      Object.assign(lcp, { median: Infinity, comparison: "worse", runs: lcp.runs.map((run, index) => (index < 3 ? { measureId: run.measureId } : run)) });
    });
    const html = htmlOf("Antigravity CLI", renderPublic(infinite));
    const row = text(rowOf(blockOf(html, "Quelques chiffres"), "Temps d&#39;affichage de la page"));
    expect(row).not.toMatch(/moins bien|mieux/);
    const cell = text(rowOf(blockOf(html, "Tableau comparatif"), "Performance"));
    expect(cell).toContain("temps d'affichage de la page : non mesuré");
    expect(cell).not.toMatch(/plus lente|plus rapide/);
  });

  it("says beside the number of flaws which runs had an unchecked point", () => {
    const row = (html: string) => text(rowOf(blockOf(html, "Quelques chiffres"), "Failles constatées ou non exclues"));
    expect(row(A)).toContain("sans compter ce que rien ne permettait de vérifier : run1 run4");
    expect(row(C)).not.toContain("sans compter");
  });

  it("gives the cause of unchecked types only for the runs whose measure says it", () => {
    const other = changed((copy) => {
      (sectionOf("claude-code", copy).measures[0] as { typeCheck?: string }).typeCheck = "tsc s'est arrêté";
    });
    const item = text(limits(other).split("<li>").find((entry) => entry.includes("tsconfig.json")) ?? "");
    expect(item).toContain("run2 run3 run4");
    expect(item).not.toContain("run1");
    expect(text(limits(other))).toMatch(/pour une autre cause, donnée par la mesure : Claude Code \(Anthropic\) run1/);
  });

  it("labels the blank applicant as the oracle fills it, and the framing with the prompt and the brief", () => {
    expect(scenarioLabel("sheet.spec.ts › sheet-applicant-required")).toBe("Fiche refusée : demandeur rempli d'espaces");
    expect(text(htmlOf("Lexique"))).toContain("la consigne de départ et le brief technique");
  });
});
