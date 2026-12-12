// Guide v1 (#241 ; revue de conception validée par Karim le 09/12). Le test
// du guide échoue sur une recommandation sans niveau ou sans source, un
// « mesuré » qui ne cite pas une campagne comptée de results/campaigns/, un
// nombre écrit à la main (en chiffres, en lettres ou dans du code), un choix
// d'outil à tout niveau, un cadrage hors « piste », et un nom d'outil, de
// modèle ou de configuration ou un verbe de préférence dans le texte rendu.
//
// Les règles d'un « mesuré » sont testées sur un modèle qui a un run
// interrompu, ce que la campagne AS-IS n'a pas : comme pour la page publique
// (#240), le « mesuré » est testé sur le modèle de la démonstration versionnée
// (results/campaigns/20261203-25755f0-reference.json), déclaré non
// démonstration en mémoire, avec deux sections de configuration bâties sur la
// section du candidat d'essai, et un run interrompu ajouté à la seconde.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { guideContext, type GuideContext, guideNames, type GuidePart, guideProblems, readGuideParts, readRetiredIds, renderGuidePages } from "../../report/guide.ts";
import { inline } from "../../report/html.ts";
import { loadReportInputs } from "../../report/load.ts";
import { type ReportModel, type ReportSection, reportModel } from "../../report/model.ts";
import { priceRange, toolTitle } from "../../report/public.ts";
import { runOrder } from "../../report/runs.ts";
import { runCountOf } from "../../score/tool-profile.ts";
import { demonstrationInputs } from "./demonstration.ts";

const base = reportModel(demonstrationInputs());
const demonstration = base.sections[0] as ReportSection;
const STOP = "20261209T000000Z-interrupted-run";
const configurationSection = (tool: string, model: string, stopped: boolean): ReportSection => {
  // Les runs mesurés de la configuration, dans son dossier de candidates/.
  const profile = { ...demonstration.profile, runs: demonstration.profile.runs.map((run, index) => ({ ...run, candidate: `candidates/${tool}-without-framing/run-${String(index + 1).padStart(2, "0")}/candidate` })) };
  return {
    ...demonstration,
    kind: "configuration",
    // Le dossier des runs de la configuration : un run de candidates/ cité par
    // un « mesuré » en vient (revue externe de #284, #294).
    label: `${tool}, without-framing`,
    declared: { tool, framing: "without-framing", model, effort: "high", offer: "offre", customModel: false },
    profile: stopped
      ? {
          ...profile,
          configuration: { ...profile.configuration, id: `${tool}-without-framing`, tool, directory: `candidates/${tool}-without-framing` },
          notComplete: { ...profile.notComplete, interrupted: [STOP] },
          traps: profile.traps.map((line) => ({ ...line, notFixedOrLost: [...line.notFixedOrLost, STOP], notComplete: [...line.notComplete, STOP] })),
        }
      : { ...profile, configuration: { ...profile.configuration, id: `${tool}-without-framing`, tool, directory: `candidates/${tool}-without-framing` } },
  };
};
const antigravity = configurationSection("antigravity-cli", "gemini-3.5-flash-lite", false);
const claude = configurationSection("claude-code", "claude-sonnet-5-5", true);
// Une configuration sans run : ni mesure, ni arrêt compté, ni en-tête.
const { header: _header, ...withoutHeader } = antigravity.profile;
const emptySection: ReportSection = {
  ...antigravity,
  measures: [],
  profile: {
    ...withoutHeader,
    runs: [],
    complete: [],
    notComplete: Object.fromEntries(Object.keys(antigravity.profile.notComplete).map((key) => [key, []])) as unknown as ReportSection["profile"]["notComplete"],
    traps: antigravity.profile.traps.map((line) => ({ ...line, fixedOrKept: [], fidelityLoss: [], notFixedOrLost: [], notEvaluable: [], notComplete: [] })),
  },
};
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
    ["a key that is not a trap", () => `${base.campaign.path}#passRate`, /key/i],
    ["no key", () => base.campaign.path, /key/i],
  ])("fails with %s", (_name, source, pattern) => {
    fails([migrer(measured(source())), verifier()], pattern);
  });

  it("fails on a versioned campaign other than the one of the report", () => {
    const other = "results/campaigns/20991231-0000000-other.json";
    const found = guideProblems([migrer(measured(`${other}#${trap}`)), verifier()], { ...context(), versioned: new Set([...context().versioned, other]) });

    expect(found.some((problem) => /not the campaign/i.test(problem)), found.join("\n")).toBe(true);
    expect(found.some((problem) => /not versioned/i.test(problem)), found.join("\n")).toBe(false);
  });

  it("fails on a campaign whose perimeter is not AS-IS", () => {
    fails([migrer(measured(`${base.campaign.path}#${trap}`)), verifier()], /AS-IS/, { ...counted, statements: "none" });
  });

  it.each([
    ["no configuration", (): ReportSection[] => []],
    ["a configuration without any run", (): ReportSection[] => [antigravity, emptySection]],
  ])("fails with %s: nothing seen is never a measure", (_name, sections) => {
    fails([migrer(measured(`${base.campaign.path}#${trap}`)), verifier()], /no run/i, { ...counted, sections: sections() });
  });

  it("shows the runs fixed with a loss of fidelity and the runs the bench could not check, as the public page does", () => {
    const [someone = "run-a", other = "run-b"] = runOrder(antigravity);
    const shown = { ...antigravity, profile: { ...antigravity.profile, traps: antigravity.profile.traps.map((line) => (line.trap === trap ? { ...line, fidelityLoss: [someone], notEvaluable: [other] } : line)) } };
    const html = renderGuidePages([migrer(measured(`${base.campaign.path}#${trap}`)), verifier()], context({ ...counted, sections: [shown, claude] })).get("migrer.md")?.html ?? "";

    expect(html).toContain("ne s'affiche plus pareil");
    expect(html).toContain("n'a pas pu vérifier");
  });

  it.each([
    ["the root of candidates/", "candidates/"],
    ["the directory of a configuration", "candidates/antigravity-cli-without-framing"],
    ["a run of a configuration out of the campaign", "candidates/claude-code-without-framing/run-01"],
  ])("fails with %s as a further source", (_name, source) => {
    fails([migrer(measured(`${base.campaign.path}#${trap} ; ${source}`)), verifier()], /run/i, { ...counted, sections: [antigravity] });
  });

  // Relecture ciblée de #295, point 3 : un run substitué est hors de N.
  it("fails with a substituted run as a further source, and passes with a measured run (witness)", () => {
    const substituted = "candidates/antigravity-cli-without-framing/run-06";
    const own = context();
    const withSubstituted: GuideContext = { ...own, runs: new Set([...own.runs, substituted]), versioned: new Set([...own.versioned, `${substituted}/candidate/candidate.json`]) };
    const found = guideProblems([migrer(measured(`${base.campaign.path}#${trap} ; ${substituted}`)), verifier()], withSubstituted);

    expect(found.some((problem) => /counted run/i.test(problem)), found.join("\n")).toBe(true);
    expect(guideProblems([migrer(measured(`${base.campaign.path}#${trap} ; candidates/antigravity-cli-without-framing/run-01`)), verifier()], withSubstituted)).toEqual([]);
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

  it.each([
    ["superieur", "Le piège est superieur ici."],
    ["majorite", "La majorite des runs laisse ce piège."],
  ])("fails with « %s », written without its accent, in its sentence", (_name, text) => {
    fails([migrer(measured(`${base.campaign.path}#${trap}`, text)), verifier()], /measured sentence/i);
  });

  it("refuses the framing category", () => {
    fails([migrer(`{#migrer-cadrage · mesuré · cadrage · ${base.campaign.path}#${trap}}\nLe tableau se lit.`), verifier()], /framing/i);
  });
});

describe("advice outside a declared recommendation", () => {
  it.each([
    ["a paragraph under a heading", verifier("## Relire", "Relisez tout ce que l'agent a écrit.")],
    ["a list under a heading", verifier("## Relire", "- Relisez tout ce que l'agent a écrit.")],
    ["a second introduction", verifier("Relisez tout ce que l'agent a écrit.")],
    ["an introduction that is a list", { file: "verifier.md", markdown: `${VERIFIER_TITLE}\n\n- Relisez tout.\n\n${observed("verifier-audit", "Auditez les dépendances.")}` }],
  ])("fails with %s", (_name, part) => {
    fails([migrer(), part], /declared recommendation/i);
  });

  it("accepts headings between recommendations (witness)", () => {
    expect(problems([migrer(), verifier("## Relire", observed("verifier-x", "Relisez."))])).toEqual([]);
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

  it.each([
    ["the root of candidates/", "candidates/"],
    ["the directory of a configuration", "candidates/antigravity-cli-without-framing"],
  ])("fails with %s, which is not a run", (_name, source) => {
    fails([migrer(), verifier(observed("verifier-x", "Relisez.", source))], /run/i);
  });

  it("fails on an anchor taken from a comment in a fenced block, and passes on a real heading (witness)", () => {
    const fake = "docs/formation/journal/999-faux.md";
    const base = context();
    const withFake: GuideContext = { ...base, versioned: new Set([...base.versioned, fake]), read: (path) => (path === fake ? "# Titre\n\n```sh\n# faux titre dans du code\n```\n" : base.read(path)) };
    const found = guideProblems([migrer(), verifier(observed("verifier-x", "Relisez.", `${fake}#faux-titre-dans-du-code`))], withFake);

    expect(found.some((problem) => /heading/i.test(problem)), found.join("\n")).toBe(true);
    expect(guideProblems([migrer(), verifier(observed("verifier-x", "Relisez.", `${fake}#titre`))], withFake)).toEqual([]);
  });

  // Relecture ciblée de #295, point 4 : clôtures imbriquées, mixtes, en ligne.
  describe("fenced blocks, as CommonMark reads them", () => {
    const fake = "docs/formation/journal/999-faux.md";
    const withFile = (markdown: string): GuideContext => {
      const own = context();
      return { ...own, versioned: new Set([...own.versioned, fake]), read: (path) => (path === fake ? markdown : own.read(path)) };
    };
    const anchored = (markdown: string, anchor: string) => guideProblems([migrer(), verifier(observed("verifier-x", "Relisez.", `${fake}#${anchor}`))], withFile(markdown));

    it.each([
      ["a longer fence around a shorter one", "# Titre\n\n````markdown\n```sh\n# toujours faux\n````\n"],
      ["a tilde fence around backticks", "# Titre\n\n~~~\n```\n# toujours faux\n~~~\n"],
    ])("takes no heading inside %s", (_name, markdown) => {
      const found = anchored(markdown, "toujours-faux");
      expect(found.some((problem) => /heading/i.test(problem)), found.join("\n")).toBe(true);
    });

    it("takes a heading after a one-line code span written with three backticks", () => {
      expect(anchored("# Titre\n\n```code```\n\n## Vrai titre\n", "vrai-titre")).toEqual([]);
    });
  });

  it("refuses an anchor on a pull request with a message about the anchor", () => {
    const found = problems([migrer(), verifier(observed("verifier-x", "Relisez.", "https://github.com/karAmmi12/migrabench/pull/126#issuecomment-1"))]);

    expect(found.some((problem) => /anchor/i.test(problem)), found.join("\n")).toBe(true);
    expect(found.some((problem) => /not versioned/i.test(problem)), found.join("\n")).toBe(false);
  });

  it.each([
    ["javascript:", "[la page](javascript:void)"],
    ["a protocol-relative address", "[la page](//example.invalid/page)"],
    ["data:", "[la page](data:text/html,x)"],
  ])("fails on a link to %s, and renders no such link", (_name, text) => {
    fails([migrer(), verifier(observed("verifier-x", `Relisez ${text}.`))], /link/i);
    expect(inline(text)).not.toContain("<a ");
  });

  // Relecture ciblée de #295, point 5 : le lien se lit sur le texte rendu ;
  // dans du code en ligne, ce n'est pas un lien.
  it.each([
    ["a code span that names javascript:", "N'utilisez pas `lien javascript:void` dans la page."],
    ["a code span that writes a link to javascript:", "N'utilisez pas `[lien](javascript:void)` dans la page."],
  ])("accepts %s, rendered without a link", (_name, text) => {
    expect(problems([migrer(), verifier(observed("verifier-x", text))])).toEqual([]);
  });

  it("accepts a link to https or to a relative page (witness)", () => {
    expect(problems([migrer(), verifier(observed("verifier-x", "Relisez [la page](https://example.invalid/page) et [la partie](migrer.md)."))])).toEqual([]);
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

  // Relecture ciblée de #295, point 7 : sans accents, un nombre reste un nombre.
  it.each([
    ["troisieme", "Relisez la troisieme porte."],
    ["premiere", "Relisez la premiere porte."],
    ["zero", "Relisez zero fichier."],
    ["moitie", "Relisez la moitie des pages."],
  ])("fails with « %s », written without its accent", (_name, text) => {
    fails([migrer(), verifier(observed("verifier-x", text))], /number/i);
  });

  it("lets « un » and « une » be articles", () => {
    expect(problems([migrer(), verifier(observed("verifier-x", "Relisez une porte et un fichier."))])).toEqual([]);
  });
});

describe("tool choice and framing", () => {
  it.each([
    ["mesuré", `{#migrer-outil · mesuré · choix d'outil · ${base.campaign.path}#${trap}}\nLe tableau se lit.`],
    ["observé", observed("migrer-outil", "Relisez.", FICHE, "choix d'outil")],
    ["piste", "{#migrer-outil · piste · choix d’outil · docs/specs/06-campagne-as-is.md}\nUne relecture pourrait suffire."],
  ])("refuses the tool choice category at the level %s", (_name, block) => {
    fails([migrer(block), verifier()], /tool choice/i);
  });

  it.each([
    ["observed", observed("migrer-cadrage", "Un inventaire des règles aide.", FICHE, "cadrage")],
  ])("refuses framing at the level %s", (_name, block) => {
    fails([migrer(block), verifier()], /framing/i);
  });

  it("accepts framing as a lead, said to be a hypothesis", () => {
    const parts = [migrer("{#migrer-cadrage · piste · cadrage · docs/specs/06-campagne-as-is.md}\nUn cadrage donné à l'agent avant la migration, avec un prompt relu, pourrait réduire les pièges laissés."), verifier()];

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

  it.each([
    ["prompt", "Relisez le prompt donné à l'agent."],
    ["cadrer", "Il faut cadrer l'agent."],
    ["cadré", "Relisez un agent cadré."],
    ["cadrée", "Relisez une migration cadrée."],
    ["encadrer", "Il faut encadrer l'agent."],
    ["encadrement", "Relisez l'encadrement de l'agent."],
    ["harnais", "Relisez le harnais de l'agent."],
    ["harness", "Relisez le harness de l'agent."],
    ["prompting", "Relisez le prompting."],
    ["systemprompt", "Relisez le systemprompt."],
  ])("fails on the framing word « %s » outside a framing lead", (_name, text) => {
    fails([migrer(), verifier(observed("verifier-x", text))], /framing/i);
  });

  // Relecture ciblée de #295, point 8 : le nom « cadre » n'est pas le cadrage.
  it.each([
    ["dans le cadre de", "Relisez la page dans le cadre de la migration."],
    ["dans un cadre précis", "Relisez la page dans un cadre précis."],
    ["des cadres", "Relisez les cadres de la page."],
  ])("lets « %s » through", (_name, text) => {
    expect(problems([migrer(), verifier(observed("verifier-x", text))])).toEqual([]);
  });

  it.each([
    ["mieux vaut", "Mieux vaut lancer un agent local."],
    ["il vaut mieux", "Il vaut mieux utiliser cet agent."],
    ["préfère", "On préfère cet agent."],
    ["préfèrent", "Ils préfèrent un modèle local."],
    ["adopté", "Cet agent est adopté."],
    ["favorisé", "Cet agent est favorisé."],
    ["opté", "On a opté pour cet agent."],
    ["recommandable", "Cet agent est recommandable."],
    ["retenez", "Retenez cet agent."],
    ["sélectionnez", "Sélectionnez cet agent."],
  ])("fails on the verb « %s », whatever the level", (_name, text) => {
    fails([migrer(), verifier(observed("verifier-x", text))], /verb/i);
    fails([migrer(`{#migrer-x · piste · migration · docs/specs/06-campagne-as-is.md}\n${text}`), verifier()], /verb/i);
  });

  it("lets the words « recommandation » and « option » through (witness)", () => {
    expect(problems([migrer(), verifier(observed("verifier-x", "Relisez chaque recommandation et chaque option."))])).toEqual([]);
  });

  it.each([
    ["glued", "Relisez ce que ClaudeCode a produit."],
    ["glued with an acronym", "Relisez ce que AntigravityCLI a produit."],
    ["glued, other tool", "Relisez ce que CodexCLI a produit."],
    ["with an accent", "Relisez ce que Claudé a produit."],
    ["a vendor with an accent", "Relisez ce que produit OpénAI."],
    ["part of a model", "Relisez ce que produit Flash Lite."],
    ["part of a model, with a hyphen", "Relisez ce que produit flash-lite."],
    ["a model of the ADRs", "Relisez ce que produit Hydrogen."],
    ["a service", "Relisez ce que produit AI Studio."],
  ])("fails when the text names a tool or a model %s", (_name, text) => {
    fails([migrer(), verifier(observed("verifier-x", text))], /names/i);
  });

  it("does not take « CLI » for a Roman numeral", () => {
    const found = problems([migrer(), verifier(observed("verifier-x", "Relisez ce que produit Antigravity\u00A0CLI."))]);

    expect(found.some((problem) => /names/i.test(problem)), found.join("\n")).toBe(true);
    expect(found.some((problem) => /number/i.test(problem)), found.join("\n")).toBe(false);
  });

  describe("names read in a configuration, absent from the vendor list", () => {
    const configuration = { id: "mon-outil-pro-sans-guide", tool: "mon-outil-pro", model: "mon-modele-xl", apiModel: "api-modele-xl", annexModels: ["annexe-mini"], servedModels: ["servi-turbo"] };
    const withNames = (): GuideContext => ({ ...context(), names: guideNames([configuration], counted) });

    it.each([
      ["a no-break space", "mon\u00A0outil\u00A0pro"],
      ["a no-break hyphen", "mon\u2011outil\u2011pro"],
      ["plain spaces", "mon modele xl"],
      ["an underscore", "mon_modele_xl"],
      ["camel case", "MonOutilPro"],
      ["glued", "monoutilpro"],
      ["an accent", "Mon Modèle XL"],
      ["an annex model", "annexe mini"],
      ["a served model", "servi turbo"],
      ["the name in the API", "api modele xl"],
      ["the configuration", "mon outil pro sans guide"],
    ])("fails with %s", (_name, name) => {
      const found = guideProblems([migrer(), verifier(observed("verifier-x", `Relisez ce que produit ${name}.`))], withNames());

      expect(found.some((problem) => /names/i.test(problem)), found.join("\n")).toBe(true);
    });

    it("passes without the name (witness)", () => {
      expect(guideProblems([migrer(), verifier(observed("verifier-x", "Relisez ce que produit l'outil."))], withNames())).toEqual([]);
    });
  });
});

describe("the rendered text", () => {
  it.each([
    ["bold inside a number", "Relisez les de**ux** fichiers.", /number/i],
    ["code inside a number", "Relisez les `de`ux fichiers.", /number/i],
    ["bold inside a Roman numeral", "Relisez le chapitre I**V**.", /number/i],
    ["a decomposed accent in a number", "Relisez Ze\u0301ro fichier.", /number/i],
    ["a decomposed accent in an ordinal", "Relisez la troisie\u0300me porte.", /number/i],
    ["a zero-width space inside a number", "Relisez les de\u200Bux fichiers.", /invisible/i],
    ["bold inside a name", "Relisez ce que Cl**aude** a produit.", /names/i],
    ["code inside a name", "Relisez ce que `Cl`aude a produit.", /names/i],
    ["a link inside a name", "Relisez ce que [Cl](https://example.invalid)aude a produit.", /names/i],
    ["a soft hyphen inside a name", "Relisez ce que Clau\u00ADde a produit.", /invisible/i],
    ["bold inside a verb", "Pré**fér**ez un agent qui relit.", /verb/i],
    ["a decomposed accent in a verb", "Pre\u0301fe\u0301rez un agent qui relit.", /verb/i],
    ["bold inside a framing word", "Relisez le ca**drage**.", /framing/i],
    ["bold inside prompt", "Relisez le pr**ompt**.", /framing/i],
  ])("fails with %s", (_name, text, pattern) => {
    fails([migrer(), verifier(observed("verifier-x", text))], pattern);
  });

  // Relecture ciblée de #295, point 1 : une mise en forme dans l'adresse d'un
  // lien ne doit ni casser la lecture du texte rendu, ni passer safeHref.
  it.each([
    ["a number split by a link whose address has bold", "Relisez les de[u](https://example.invalid/**x**)x fichiers.", /number/i],
    ["a name split by a link whose address has bold", "Relisez ce que Cl[a](https://example.invalid/**x**)ude a produit.", /names/i],
    ["javascript: in bold as an address", "Voir [ici](**javascript:void**).", /link/i],
  ])("fails with %s", (_name, text, pattern) => {
    fails([migrer(), verifier(observed("verifier-x", text))], pattern);
  });

  // Relecture ciblée de #295, point 2 : caractères de contrôle et marques
  // invisibles (\p{Cc}, \p{Mn} restant après NFC).
  it.each([
    ["a control character before javascript:", "Voir [ici](\u0001javascript:void)."],
    ["a control character before //", "Voir [ici](\u0001//evil.example/x)."],
    ["a control character in a number", "Relisez les de\u0001ux fichiers."],
    ["a control character in a verb", "Pré\u0001férez un agent."],
    ["a control character in a framing word", "Relisez le ca\u0001drage."],
    ["a grapheme joiner in a number", "Relisez les de\u034Fux fichiers."],
    ["a grapheme joiner in a Roman numeral", "Relisez le chapitre I\u034FV."],
    ["a variation selector in a number", "Relisez les de\uFE00ux fichiers."],
    ["a grapheme joiner in a comparison", "Relisez le meil\u034Fleur run."],
  ])("fails with %s", (_name, text) => {
    fails([migrer(), verifier(observed("verifier-x", text))], /invisible/i);
  });

  // Dernière relecture de #295, remarque 1 : U+3164 (lettre, mais ignorable
  // par défaut) n'est ni \p{Cf} ni \p{Mn}.
  it.each([
    ["a Hangul filler in a number", "Relisez les de\u3164ux fichiers.", /number/i],
    ["a Hangul filler in a verb", "Pré\u3164férez un agent.", /verb/i],
  ])("fails with %s", (_name, text, pattern) => {
    fails([migrer(), verifier(observed("verifier-x", text))], /invisible/i);
    fails([migrer(), verifier(observed("verifier-x", text))], pattern);
  });

  it.each([
    ["a number", "Relisez les de\u0001ux fichiers.", /number/i],
    ["a verb", "Pré\u0001férez un agent.", /verb/i],
    ["a framing word", "Relisez le ca\u0001drage.", /framing/i],
    ["a Roman numeral", "Relisez le chapitre I\u034FV.", /number/i],
    ["a link", "Voir [ici](\u0001javascript:void).", /link/i],
  ])("still reads %s behind an invisible character", (_name, text, pattern) => {
    fails([migrer(), verifier(observed("verifier-x", text))], pattern);
  });

  it("refuses a measured sentence with a hidden comparison", () => {
    fails([migrer(`{#migrer-mesure · mesuré · migration · ${base.campaign.path}#${trap}}\nLe piège est meil\u034Fleur ici.`), verifier()], /measured sentence/i);
  });

  it("renders no link behind a control character", () => {
    expect(inline("[ici](\u0001javascript:void)")).not.toContain("<a ");
  });

  it("applies no formatting inside the address of a link", () => {
    expect(inline("[ici](https://example.invalid/**x**)")).not.toContain("<strong>");
    expect(inline("[**ici**](https://example.invalid/x)")).toBe('<a href="https://example.invalid/x"><strong>ici</strong></a>');
  });

  it("refuses an invisible character in a heading too", () => {
    fails([migrer("## Re\u200Blire"), verifier()], /invisible/i);
  });
});

// Dossiers temporaires des tests de fichiers du guide.
const temporaryRoots: string[] = [];

describe("the files of the guide", () => {
  const root = () => {
    const directory = mkdtempSync(join(tmpdir(), "guide-"));
    temporaryRoots.push(directory);
    return directory;
  };

  afterAll(() => {
    for (const directory of temporaryRoots) rmSync(directory, { recursive: true, force: true });
  });

  it("refuses a missing docs/guide/, never an empty guide", () => {
    expect(() => readGuideParts(root())).toThrow(/docs\/guide/);
  });

  it.each([
    ["missing", undefined],
    ["not a list", '{"id": "x"}'],
    ["a list of something else than identifiers", "[1]"],
  ])("refuses a retired-ids.json %s", (_name, content) => {
    const directory = root();
    mkdirSync(join(directory, "docs/guide"), { recursive: true });
    if (content !== undefined) writeFileSync(join(directory, "docs/guide/retired-ids.json"), content);
    expect(() => readRetiredIds(directory)).toThrow(/retired-ids\.json/);
  });

  it("reads the versioned retired-ids.json (witness)", () => {
    expect(Array.isArray(readRetiredIds(ROOT))).toBe(true);
  });
});

// Relecture ciblée de #295, point 6 : rien ne reste dans le dossier temporaire.
describe("the temporary roots of the tests above", () => {
  it("are removed once their tests have run", () => {
    expect(temporaryRoots.length).toBeGreaterThan(0);
    expect(temporaryRoots.filter((directory) => existsSync(directory))).toEqual([]);
  });
});

// Contenu mesuré (#241, après la phase D) : les chiffres d'une page du guide
// portent la même mise en garde que ceux de la page publique (spec 06, « Page
// publique v1 » ; ADR 0015, décision 6).
describe("the warning of a page that shows measured figures", () => {
  const measured = `{#verifier-mesure · mesuré · vérification · ${base.campaign.path}#${trap}}\nRelisez ce piège.`;
  const pages = renderGuidePages([migrer(), verifier(measured)], context());
  const html = pages.get("verifier.md")?.html ?? "";

  it("gives the access and the price, with its unit, next to the figures of each configuration", () => {
    for (const section of [antigravity, claude]) {
      const row = html.split("<tr>").slice(1).find((line) => line.includes(toolTitle(section))) ?? "";
      expect(row).toContain(`accès : ${section.declared?.offer}`);
      expect(row).toContain(`prix du modèle : ${priceRange(section)} par million de jetons, en entrée et en sortie, tarif API public`);
    }
  });

  it("captions the table as totals by configuration, not run by run", () => {
    expect(html).toMatch(/<caption>[^<]*, par configuration<\/caption>/);
    expect(html).not.toContain("run par run");
  });

  it("comes before the first figure: access, ranges that differ, no tool recommended, few runs", () => {
    const warning = html.slice(html.indexOf('<div class="banner"'), html.indexOf("</div>"));
    expect(html.indexOf('<div class="banner"')).toBeGreaterThan(-1);
    expect(html.indexOf("</div>")).toBeLessThan(html.indexOf("<table>"));
    for (const section of [antigravity, claude]) expect(warning).toContain(`${toolTitle(section)} : accès ${section.declared?.offer}`);
    expect(warning).toContain("Les modèles ne sont pas de la même gamme");
    expect(warning).toContain("Cette page ne recommande aucun outil.");
    expect(warning).toContain("aucune signification statistique");
    expect(warning).toContain("une seule petite application");
  });

  // Relecture externe de #302 (6224845), points 1 à 3.
  it("stands right under the heading of the first measured section, not at the top of the page", () => {
    const own = renderGuidePages([migrer(), verifier("## Ces pièges, mesurés", measured)], context()).get("verifier.md")?.html ?? "";
    expect(own).toContain('<h2>Ces pièges, mesurés</h2>\n<div class="banner" role="note" id="mise_en_garde">');
    expect(own.indexOf('id="verifier-audit"')).toBeLessThan(own.indexOf('id="mise_en_garde"'));
  });

  it("is recalled with a link inside each measured recommendation, before its table, and nowhere else", () => {
    const second = measured.replace("#verifier-mesure ", "#verifier-autre ");
    const own = renderGuidePages([migrer(), verifier(measured, second)], context()).get("verifier.md")?.html ?? "";
    const sections = own.split("<section ").slice(1).map((section) => section.split("</section>")[0] as string);
    expect(own.split('id="mise_en_garde"')).toHaveLength(2);
    for (const section of sections) {
      const isMeasured = section.includes("<table>");
      expect(section.split("<table>")[0]?.includes('href="#mise_en_garde"')).toBe(isMeasured);
    }
    expect(sections.filter((section) => section.includes("<table>"))).toHaveLength(2);
  });

  it("gives the limit of a custom model, only for a configuration that declares one, and leads to the limits of the public page", () => {
    const custom = { ...antigravity, declared: { ...antigravity.declared!, customModel: true } };
    const own = renderGuidePages([migrer(), verifier(measured)], context({ ...counted, sections: [custom, claude] })).get("verifier.md")?.html ?? "";
    expect(own).toContain("gemini-3.5-flash-lite n&#39;est pas dans la liste des modèles d&#39;Antigravity CLI (Google)");
    expect(own).toContain("hors de son usage prévu");
    expect(own).toContain('href="../public.html#limites"');
    expect(html).not.toContain("hors de son usage prévu");
  });

  it("defines N, a run that is not complete and a run that the bench could not check", () => {
    const warning = html.slice(html.indexOf('<div class="banner"'), html.indexOf("</div>"));
    expect(warning).toContain("N est le nombre de runs comptés");
    expect(warning).toContain("Run non complet");
    expect(warning).toContain("que le banc n&#39;a pas pu vérifier");
    expect(warning).toContain("ni une réussite ni un échec constaté");
  });

  it("says the perimeter in plain words", () => {
    const perimeter = html.slice(html.indexOf("</table>"), html.indexOf("</section>", html.indexOf("</table>")));
    expect(perimeter).toContain("Ce que couvrent ces chiffres");
    expect(perimeter).toContain("une seule application ancienne");
    expect(perimeter).not.toContain("Périmètre :");
  });

  it("is absent from a page without any measured figure", () => {
    expect(pages.get("migrer.md")?.html).not.toContain('class="banner"');
  });
});

describe("the versioned guide", () => {
  const model = reportModel(loadReportInputs(ROOT));
  const parts = readGuideParts(ROOT);
  const verifierText = parts.find(({ file }) => file === "verifier.md")?.markdown ?? "";

  it("passes its own rules on the campaign of the report", () => {
    expect(guideProblems(parts, guideContext(ROOT, model))).toEqual([]);
  });

  it("measures each trap of the campaign once, in « Vérifier »", () => {
    const keys = [...verifierText.matchAll(/^\{#\S+ · mesuré · vérification · (\S+)#(\S+)\}$/gm)].map((match) => [match[1], match[2]]);
    expect(keys).toEqual(model.traps.map(({ id }) => [model.campaign.path, id]));
  });

  // Relecture externe de #302 (6224845) : chaque phrase dit ce que le banc
  // vérifie (gates/role.ts, oracle/scenarios/), sans plus.
  const sentence = (id: string) => verifierText.split(`{#${id} `)[1]?.split("\n")[1] ?? "";
  it.each([
    ["verifier-piege-tableaux", ["les tableaux de mise en page qui restent", "les tableaux de données gardent leur rôle"]],
    ["verifier-piege-role", ["directement", "par son adresse"]],
    ["verifier-piege-saisie", ["longueur maximale", "à la frappe"]],
    ["verifier-piege-clavier", ["à l'ouverture de la recherche et de la fiche", "Tab", "Ctrl+S", "sur la fiche"]],
    ["verifier-controle-sans-examen", ["ni une réussite ni un échec constaté", "ne le comptez jamais comme une réussite"]],
  ])("says in %s what the bench checks", (id, expected) => {
    for (const part of expected) expect(sentence(id)).toContain(part);
  });

  it("leads to the public page from both parts", () => {
    const pages = renderGuidePages(parts, guideContext(ROOT, model));
    for (const part of parts) expect(pages.get(part.file)?.html, part.file).toContain('<a href="../public.html">');
  });

  it("gives a short access next to the figures, read from the offer of the configuration", () => {
    const html = renderGuidePages(parts, guideContext(ROOT, model)).get("verifier.md")?.html ?? "";
    const rows = html.split('<th scope="row">').slice(1);
    expect(rows.filter((row) => row.includes("accès : offre gratuite d&#39;AI Studio ;"))).toHaveLength(model.traps.length);
    expect(rows.filter((row) => row.includes("accès : abonnement Claude Pro ;"))).toHaveLength(model.traps.length);
  });

  it("is refused on a demonstration campaign: its measured figures have no source there", () => {
    expect(() => renderGuidePages(parts, guideContext(ROOT, base))).toThrow(/demonstration/i);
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
