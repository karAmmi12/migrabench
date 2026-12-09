// Guide v1 (#241 ; revue de conception validée par Karim le 09/12). Le test
// du guide échoue sur une recommandation sans niveau ou sans source, un
// « mesuré » qui ne cite pas une campagne comptée de results/campaigns/, un
// nombre écrit à la main (en chiffres, en lettres ou dans du code), un choix
// d'outil à tout niveau, un cadrage hors « piste », et un nom d'outil, de
// modèle ou de configuration ou un verbe de préférence dans le texte rendu.
//
// La campagne comptée n'a pas tourné : comme pour la page publique (#240), le
// « mesuré » est testé sur le modèle de la démonstration versionnée
// (results/campaigns/20261203-25755f0-reference.json), déclaré non
// démonstration en mémoire, avec deux sections de configuration bâties sur la
// section du candidat d'essai, et un run interrompu ajouté à la seconde.
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { guideContext, type GuideContext, type GuidePart, guideProblems, renderGuidePages } from "../../report/guide.ts";
import { loadReportInputs } from "../../report/load.ts";
import { type ReportModel, type ReportSection, reportModel } from "../../report/model.ts";
import { toolTitle } from "../../report/public.ts";
import { runCountOf } from "../../score/tool-profile.ts";

const base = reportModel(loadReportInputs(ROOT));
const demonstration = base.sections[0] as ReportSection;
const STOP = "20261209T000000Z-interrupted-run";
const configurationSection = (tool: string, model: string, stopped: boolean): ReportSection => {
  const { profile } = demonstration;
  return {
    ...demonstration,
    kind: "configuration",
    label: `${tool}, without-framing`,
    declared: { tool, framing: "without-framing", model, effort: "high", offer: "offre", customModel: false },
    profile: stopped
      ? {
          ...profile,
          notComplete: { ...profile.notComplete, interrupted: [STOP] },
          traps: profile.traps.map((line) => ({ ...line, notFixedOrLost: [...line.notFixedOrLost, STOP], notComplete: [...line.notComplete, STOP] })),
        }
      : profile,
  };
};
const antigravity = configurationSection("antigravity-cli", "gemini-3.5-flash-lite", false);
const claude = configurationSection("claude-code", "claude-sonnet-5-5", true);
const counted: ReportModel = { ...base, demonstration: false, statements: "as-is", sections: [antigravity, claude] };
const trap = base.traps[0]?.id as string;

const MIGRER_TITLE = "# Migrer avec un agent";
const VERIFIER_TITLE = "# Vérifier une migration faite par un agent";
const FICHE = "docs/formation/journal/137-audit-dependances-osv-scanner.md";
const RETRO = "docs/formation/retros/etape-3.md";
const observed = (id: string, text: string, source = FICHE, category = "vérification") => `{#${id} · observé · ${category} · ${source}}\n${text}`;
const verifier = (...blocks: string[]): GuidePart => ({ file: "verifier.md", markdown: [VERIFIER_TITLE, observed("verifier-audit", "Auditez les dépendances sur un fichier de verrouillage relu."), ...blocks].join("\n\n") });
const migrer = (...blocks: string[]): GuidePart => ({ file: "migrer.md", markdown: [MIGRER_TITLE, "Ce que l'on sait de la migration avec un agent.", ...blocks].join("\n\n") });

const context = (model: ReportModel = counted): GuideContext => guideContext(ROOT, model);
const problems = (parts: GuidePart[], model?: ReportModel) => guideProblems(parts, context(model));
const fails = (parts: GuidePart[], pattern: RegExp, model?: ReportModel) => {
  const found = problems(parts, model);
  expect(found.some((problem) => pattern.test(problem)), found.join("\n")).toBe(true);
};

describe("a valid guide", () => {
  it("passes with the two parts and sourced recommendations", () => {
    expect(problems([migrer(), verifier()])).toEqual([]);
  });

  it("renders the level, the category and the source next to the sentence, with an anchor", () => {
    const html = renderGuidePages([migrer(), verifier()], context()).get("verifier.md")?.html ?? "";

    expect(html).toContain('id="verifier-audit"');
    expect(html).toContain("Observé");
    expect(html).toContain(FICHE);
    expect(html).toContain("Auditez les dépendances sur un fichier de verrouillage relu.");
  });

  it("accepts a source that is a pull request of the repository, or a heading of a retro", () => {
    expect(problems([migrer(observed("migrer-pr", "Gardez la sortie brute dans l'historique.", "https://github.com/karAmmi12/migrabench/pull/126", "migration")), verifier(observed("verifier-retro", "Traitez un contrôle qui n'a rien examiné comme non évaluable.", `${RETRO}#règles-adoptées-pendant-létape`))])).toEqual([]);
  });

  it("says « Non testé » for a lead, written by the generator", () => {
    const html = renderGuidePages([migrer("{#migrer-piste · piste · migration · docs/adr/0010-candidat-d-essai-et-copie-expurgee.md}\nLa copie expurgée pourrait suffire à l'agent."), verifier()], context()).get("migrer.md")?.html ?? "";

    expect(html).toContain("Non testé");
  });
});

describe("a measured recommendation", () => {
  const measured = (source: string, text = "Le piège laissé se lit dans le tableau.") => `{#migrer-mesure · mesuré · migration · ${source}}\n${text}`;

  it("gives k on N for every configuration of the campaign, in the order of the public page, with its perimeter", () => {
    const html = renderGuidePages([migrer(measured(`${base.campaign.path}#${trap}`)), verifier()], context()).get("migrer.md")?.html ?? "";
    const line = (section: ReportSection) => section.profile.traps.find((entry) => entry.trap === trap);

    expect(html.indexOf(toolTitle(antigravity))).toBeGreaterThan(-1);
    expect(html.indexOf(toolTitle(antigravity))).toBeLessThan(html.indexOf(toolTitle(claude)));
    for (const section of [antigravity, claude]) {
      expect(html).toContain(`${line(section)?.fixedOrKept.length} sur ${runCountOf(section.profile)}`);
      expect(html).toContain(`${line(section)?.notFixedOrLost.length} sur ${runCountOf(section.profile)}`);
    }
    for (const part of ["AS-IS", "budget nul", base.campaign.path, base.benchCommit]) expect(html).toContain(part);
  });

  it("counts an interrupted run in N and shows its cause", () => {
    const html = renderGuidePages([migrer(measured(`${base.campaign.path}#${trap}`)), verifier()], context()).get("migrer.md")?.html ?? "";

    expect(runCountOf(claude.profile)).toBe(runCountOf(antigravity.profile) + 1);
    expect(html).toContain("run interrompu");
  });

  it("accepts a run of candidates/ as a further source", () => {
    expect(problems([migrer(measured(`${base.campaign.path}#${trap} ; candidates/antigravity-cli-without-framing/run-01/candidate/candidate.json`)), verifier()])).toEqual([]);
  });

  it.each([
    ["a source outside results/", () => FICHE, /measured.*campaign/i],
    ["a run of candidates/ alone (B2)", () => "candidates/antigravity-cli-without-framing/run-01/candidate/candidate.json", /measured.*campaign/i],
    ["a file of results/ that is not a campaign", () => "results/configurations/claude-code-without-framing.json#T1", /measured.*campaign/i],
    ["a campaign file that is not versioned", () => `results/campaigns/20991231-0000000-absent.json#${trap}`, /not versioned/i],
    ["a campaign other than the one of the report", () => `results/campaigns/other.json#${trap}`, /not versioned|not the campaign/i],
    ["a key that is not a trap", () => `${base.campaign.path}#passRate`, /key/i],
    ["no key", () => base.campaign.path, /key/i],
  ])("fails with %s", (_name, source, pattern) => {
    fails([migrer(measured(source())), verifier()], pattern);
  });

  it("fails on a demonstration campaign", () => {
    fails([migrer(measured(`${base.campaign.path}#${trap}`)), verifier()], /demonstration/i, base);
  });

  it.each([
    ["a comparison", "Le piège est mieux traité ici."],
    ["a quantifier", "Aucun run ne garde ce piège."],
    ["framing", "Sans cadrage, le piège reste."],
  ])("fails with %s in its sentence", (_name, text) => {
    fails([migrer(measured(`${base.campaign.path}#${trap}`, text)), verifier()], /measured|framing/i);
  });

  it("refuses the framing category", () => {
    fails([migrer(`{#migrer-cadrage · mesuré · cadrage · ${base.campaign.path}#${trap}}\nLe tableau se lit.`), verifier()], /framing/i);
  });
});

describe("the form of a recommendation", () => {
  it.each([
    ["no level", "{#verifier-x · vérification · docs/formation/retros/etape-3.md}\nRelisez.", /declaration/i],
    ["no source", "{#verifier-x · observé · vérification}\nRelisez.", /declaration/i],
    ["an unknown level", `{#verifier-x · probable · vérification · ${FICHE}}\nRelisez.`, /level/i],
    ["an unknown category", `{#verifier-x · observé · divers · ${FICHE}}\nRelisez.`, /category/i],
    ["an identifier out of form", `{#Verifier_X · observé · vérification · ${FICHE}}\nRelisez.`, /identifier/i],
    ["no sentence", `{#verifier-x · observé · vérification · ${FICHE}}`, /sentence/i],
    ["an observed source that is not a fiche, a retro or a pull request", observed("verifier-x", "Relisez.", "docs/adr/0010-candidat-d-essai-et-copie-expurgee.md"), /source/i],
    ["a source that is not versioned", observed("verifier-x", "Relisez.", "docs/formation/journal/absent.md"), /not versioned/i],
    ["a heading that the file does not have", observed("verifier-x", "Relisez.", `${RETRO}#titre-absent`), /heading/i],
    ["a pull request of another repository", observed("verifier-x", "Relisez.", "https://github.com/someone/else/pull/1"), /source/i],
    ["a level inherited by every object", `{#verifier-x · constructor · vérification · ${FICHE}}\nRelisez.`, /level/i],
    ["an anchor on a file that is not Markdown", observed("verifier-x", "Relisez.", "candidates/antigravity-cli-without-framing/run-01/candidate/candidate.json#name"), /anchor/i],
    ["a declaration in the middle of a paragraph", `Relisez.\n{#verifier-x · observé · vérification · ${FICHE}}`, /declaration/i],
  ])("fails with %s", (_name, block, pattern) => {
    fails([migrer(), verifier(block)], pattern);
  });

  it("accepts a versioned directory of a run as a source", () => {
    expect(problems([migrer(), verifier(observed("verifier-run", "Relisez la sortie du run.", "candidates/antigravity-cli-without-framing/run-01"))])).toEqual([]);
  });

  it("fails on an identifier used twice, even across parts", () => {
    fails([migrer(observed("verifier-audit", "Relisez.", FICHE, "migration")), verifier()], /twice/i);
  });

  it("fails on an identifier that was retired, and passes without it (witness)", () => {
    const found = guideProblems([migrer(), verifier()], { ...context(), retired: ["verifier-audit"] });

    expect(found.some((problem) => /retired/i.test(problem)), found.join("\n")).toBe(true);
    expect(problems([migrer(), verifier()])).toEqual([]);
  });
});

describe("numbers", () => {
  it.each([
    ["digits in a sentence", observed("verifier-x", "Relisez les 3 portes.")],
    ["digits in code", observed("verifier-x", "Relisez `tsconfig.v2.json`.")],
    ["a number in letters", observed("verifier-x", "Relisez les deux fichiers.")],
    ["an ordinal", observed("verifier-x", "Relisez la troisième porte.")],
    ["a percentage", observed("verifier-x", "Relisez cent pour cent des pages.")],
    ["a Roman numeral", observed("verifier-x", "Relisez le chapitre IV.")],
    ["digits in an introduction", "Ce guide a 2 parties."],
    ["digits in a heading", "## Partie 2"],
  ])("fails with %s", (_name, block) => {
    fails([migrer(), verifier(block)], /number/i);
  });

  it("lets « un » and « une » be articles", () => {
    expect(problems([migrer(), verifier(observed("verifier-x", "Relisez une porte et un fichier."))])).toEqual([]);
  });
});

describe("tool choice and framing", () => {
  it("refuses the tool choice category at every level", () => {
    fails([migrer(observed("migrer-outil", "Relisez.", FICHE, "choix d'outil")), verifier()], /tool choice/i);
  });

  it.each([
    ["observed", observed("migrer-cadrage", "Un inventaire des règles aide.", FICHE, "cadrage")],
  ])("refuses framing at the level %s", (_name, block) => {
    fails([migrer(block), verifier()], /framing/i);
  });

  it("accepts framing as a lead, said to be a hypothesis", () => {
    const parts = [migrer("{#migrer-cadrage · piste · cadrage · docs/specs/06-campagne-as-is.md}\nUn inventaire des règles donné à l'agent avant la migration pourrait réduire les pièges laissés."), verifier()];

    expect(problems(parts)).toEqual([]);
    expect(renderGuidePages(parts, context()).get("migrer.md")?.html).toContain("Hypothèse");
  });

  it.each([
    ["a tool", observed("verifier-x", "Relisez ce que Claude Code a produit.")],
    ["a vendor", observed("verifier-x", "Relisez ce que produit un modèle de Google.")],
    ["a model of a configuration", observed("verifier-x", "Relisez `claude-sonnet-5-5`.")],
    ["a configuration", observed("verifier-x", "Relisez `antigravity-cli-without-framing`.")],
    ["a tool in an introduction", "Ce guide parle de Codex."],
  ])("fails when the text names %s, whatever the declared category", (_name, block) => {
    fails([migrer(), verifier(block)], /names/i);
  });

  it.each([
    ["préférez", observed("verifier-x", "Préférez un agent qui relit.")],
    ["privilégiez", observed("verifier-x", "Privilégiez un agent qui relit.")],
    ["choisissez", observed("verifier-x", "Choisissez un agent qui relit.")],
    ["nous recommandons", observed("verifier-x", "Nous recommandons un agent qui relit.")],
  ])("fails on the verb « %s »", (_name, block) => {
    fails([migrer(), verifier(block)], /verb/i);
  });

  it("fails on framing words outside a framing lead", () => {
    fails([migrer(), verifier(observed("verifier-x", "Relisez le prompt donné à l'agent."))], /framing/i);
  });
});

describe("the parts", () => {
  it("fails without the part « Vérifier »", () => {
    fails([migrer()], /verifier\.md/i);
  });

  it("fails when « Vérifier » has no observed recommendation", () => {
    fails([migrer(), { file: "verifier.md", markdown: `${VERIFIER_TITLE}\n\n{#verifier-piste · piste · vérification · ${FICHE}}\nUne relecture pourrait suffire.` }], /observed/i);
  });

  it("fails on a part with another title, or on a file that is no part", () => {
    fails([migrer(), { ...verifier(), markdown: verifier().markdown.replace(VERIFIER_TITLE, "# Vérifier") }], /title/i);
    fails([migrer(), verifier(), { file: "autre.md", markdown: "# Autre" }], /autre\.md/i);
  });
});
