// Les pages de la vraie campagne AS-IS (#240 ; décisions de Karim du 11/12) :
// chaque run dit ses scénarios réussis, échoués et non atteints, la cause
// versionnée à côté de sa mesure, et chaque chiffre le modèle qui l'a produit.
// Les valeurs attendues viennent des
// mesures versionnées (results/counted/, exécutions 48835523347 et
// 48835757206 pour les runs 01 et 02 d'Antigravity) et des journaux des runs.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { loadReportInputs, measureEvidence } from "../../report/load.ts";
import { type ReportModel, type ReportSection, reportModel } from "../../report/model.ts";
import { limits, notCompared, quotaBlock, renderPublic } from "../../report/public.ts";
import { quotaWaits } from "../../report/quota.ts";
import { renderTechnical } from "../../report/technical.ts";
import { ANTIGRAVITY_CLI } from "../../runner/agents/antigravity-cli.ts";
import { CLAUDE_CODE } from "../../runner/agents/claude-code.ts";
import { generatePages } from "../../report/generate.ts";
import { CRITERION_WORDING, EVIDENCE_WORDING, PRICE_RANGES } from "../../report/wording.ts";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
const model = reportModel(loadReportInputs(ROOT));
const page = renderPublic(model);
const technical = renderTechnical(model);
const sectionOf = (tool: string) => model.sections.find(({ declared }) => declared?.tool === tool) as ReportSection;
const claude = sectionOf("claude-code");
const antigravity = sectionOf("antigravity-cli");
// Le HTML de la section d'un outil : de son titre au titre de niveau 2 suivant.
const htmlOf = (name: string, from = page) => from.split("<h2>").find((part) => part.startsWith(name)) as string;
const antigravityHtml = htmlOf("Antigravity CLI");
const claudeHtml = htmlOf("Claude Code");
const block = (html: string, title: string) => text(html.split("<h3>").find((part) => part.startsWith(title)) ?? "");
const run = (n: number) => antigravity.measures[n - 1] as ReportSection["measures"][number];

describe("the scenarios of each run", () => {
  it("are counted as passed, failed and not reached, in the public page", () => {
    const shown = block(antigravityHtml, "Scénarios d&#39;usage, run par run");

    expect(shown).toContain("run1 0 2 36");
    expect(shown).toContain("run2 19 12 7");
    expect(shown).toContain("run3 37 1 0");
    expect(block(claudeHtml, "Scénarios d&#39;usage, run par run")).toContain("run5 38 0 0");
  });

  it("are counted in the same way in the technical page, in words and not in raw JSON", () => {
    expect(text(technical)).toContain("0 réussi, 2 échoués, 36 non atteints, sur 38");
    expect(text(technical)).toContain("19 réussis, 12 échoués, 7 non atteints, sur 38");
    expect(text(technical)).not.toContain("{\"scenarios\"");
  });

  it("say in a sentence that no scenario passed, never a bare 0 %", () => {
    expect(text(page)).toContain("l'application a démarré, mais aucun scénario n'a réussi ; 36 sur 38 n'ont pas pu être atteints");
    expect(text(page)).not.toMatch(/(?<!\d)0 %/);
    expect(block(antigravityHtml, "Quelques chiffres")).toContain("aucun réussi dans 1 run, de 50 % à 97 % dans les 4 autres");
  });

  it("say that a scenario that was not reached never counts as passed", () => {
    expect(block(antigravityHtml, "Scénarios d&#39;usage, run par run")).toContain("jamais comme une réussite");
  });

  it("no longer say that a complete run could be judged", () => {
    expect(page).not.toContain("a pu être jugée");
    expect(text(antigravityHtml)).toContain("l'application a été construite et a démarré. Cela ne dit pas que ses scénarios ont pu être joués");
  });
});

describe("the introduced defects", () => {
  const shown = block(antigravityHtml, "Défauts introduits");
  const [failed = "", notReached = ""] = shown.split("Non atteint ou non vérifié");

  it("split what failed from what was not reached or checked, run by run", () => {
    expect(failed).toContain("Échec constaté");
    // Le run 01 n'a pas atteint ce scénario, le run 02 l'a échoué.
    const outcomes = [1, 2].map((n) => antigravity.profile.profiles[n - 1]?.introducedDefects?.flatMap((defect) => ("scenario" in defect && defect.scenario.endsWith("› search-empty-form") ? [defect.outcome] : [])));
    expect(outcomes).toEqual([["unreached"], ["failed"]]);
    expect(failed).toMatch(/search-empty-form \) : dans 1 sur 5 run2/);
    expect(notReached).toMatch(/search-empty-form \) : dans 1 sur 5 run1/);
  });

  it("keep every defect of the profile, none lost and none counted twice", () => {
    const listed = antigravity.profile.introducedDefects.reduce((sum, { runs }) => sum + runs.length, 0);
    const items = antigravityHtml.split("<h3>").find((part) => part.startsWith("Défauts introduits")) as string;
    expect(items.split("<li>").slice(1).reduce((sum, item) => sum + item.split('href="technical.html#').length - 1, 0)).toBe(listed);
  });

  it("are split in the technical page too", () => {
    expect(technical).toContain('<th scope="col">Échec constaté</th><th scope="col">Non atteint ou non vérifié</th>');
  });
});

describe("the number of runs behind a median", () => {
  it("names the run without a speed reading, and how it counts", () => {
    const shown = block(antigravityHtml, "Quelques chiffres");

    expect(antigravity.profile.lighthouse?.lcp).toMatchObject({ denominator: 5, notMeasured: 1 });
    expect(shown).toContain("médiane 164,32 ms (4 runs mesurés sur 5 ; sans mesure, run1 compte comme la pire valeur)");
    expect(block(claudeHtml, "Quelques chiffres")).toContain("médiane 206,68 ms (5 runs mesurés sur 5)");
  });

  it("links only the runs that were measured as the source of the median", () => {
    const row = antigravityHtml.split("<tr>").find((part) => part.includes("Temps d&#39;affichage de la page</th>"))?.split("</tr>")[0] as string;
    expect(row.split('<span class="runs">').at(-1)).not.toContain(run(1).measureId);
  });

  it("is said in the comparison table, for the cost and for the quota wait", () => {
    expect(block(antigravityHtml, "Tableau comparatif")).toContain("4 runs mesurés sur 5");
    expect(block(antigravityHtml, "Tableau comparatif")).toMatch(/durée du travail de l'agent : médiane 9 min 57 s sur 5 lancements/);
    expect(text(quotaBlock(antigravity))).toMatch(/médiane 7 min 7 s sur 5 runs/);
  });
});

describe("the model beside each figure", () => {
  it.each([["Claude Code", claudeHtml, "claude-sonnet-5-5, effort high, gamme de prix 2 $ et 10 $"], ["Antigravity CLI", antigravityHtml, "gemini-3.5-flash-lite, effort high, gamme de prix 0,30 $ et 2,50 $"]])("is in every part and every table of %s, with its price range", (_tool, html, tag) => {
    const parts = html.split("<h3>").slice(1);
    expect(parts.length).toBeGreaterThan(6);
    for (const part of parts) expect(text(part.split("</h3>")[0] as string), part.slice(0, 60)).toContain(tag);
    const heads = [...html.matchAll(/<thead>(.*?)<\/thead>/g)].map(([, head]) => text(head as string));
    expect(heads.length).toBeGreaterThan(5);
    for (const head of heads) expect(head).toContain(tag);
  });

  it("has a price range for the model of every configuration", () => {
    for (const { declared } of model.sections) expect(PRICE_RANGES[declared?.model ?? ""], declared?.model).toBeDefined();
  });

  it("says that the models are not of the same range, and that no figure compares the tools in general", () => {
    const shown = text(notCompared(model));

    expect(shown).toContain("Les modèles ne sont pas de la même gamme");
    expect(shown).toContain("Antigravity CLI (Google) a tourné avec gemini-3.5-flash-lite");
    expect(shown).toContain("Claude Code (Anthropic) avec claude-sonnet-5-5");
    expect(shown).toContain("Aucun ne se lit comme « un outil contre un autre » en général");
  });

  // #297, point 5 : deux configurations du même outil et du même modèle,
  // avec deux efforts, sont deux configurations.
  it("names every effort of a tool and a model run with two efforts", () => {
    const low = { ...claude, label: `${claude.label} low`, declared: { ...claude.declared!, effort: "low" } };
    const shown = text(notCompared({ ...model, sections: [...model.sections, low] }));
    expect(shown).toContain("claude-sonnet-5-5, effort high");
    expect(shown).toContain("claude-sonnet-5-5, effort low");
  });

  it("does not speak of two ranges for a single model (witness)", () => {
    expect(text(notCompared({ ...model, sections: [claude] }))).not.toContain("même gamme");
  });
});

describe("the versioned cause of a result", () => {
  it("is said in plain words for the runs 01 and 02 of Antigravity, with a link to its record", () => {
    for (const n of [1, 2]) {
      const { evidence, path } = run(n);
      expect(evidence?.path).toBe(`${path}/evidence.json`);
      expect(antigravityHtml).toContain(`${path}/evidence.json`);
      expect(text(technical)).toContain(evidence?.shows);
    }
    const shown = block(antigravityHtml, "Scénarios d&#39;usage, run par run");
    expect(shown).toContain("La construction a rangé la page d'accueil dans un dossier, et le serveur la cherche dans un autre");
    expect(shown).toContain("le lien « Remise » ne s'affiche pas");
    expect(shown).toContain("Ces constats portent sur ces candidats, pas sur l'outil en général");
  });

  it("is shown for no other run, and for no run of the other tool", () => {
    expect(model.sections.flatMap(({ measures }) => measures).filter(({ evidence }) => evidence !== undefined)).toEqual([run(1), run(2)]);
    expect(claudeHtml).not.toContain("evidence.json");
  });

  // Un vrai relevé, copié de results/counted/ (exécution 48835523347).
  const root = mkdtempSync(join(tmpdir(), "migrabench-evidence-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const copy = (change: (record: Record<string, unknown>) => void) => {
    cpSync(join(ROOT, run(1).path, "evidence.json"), join(root, "evidence.json"));
    const record = JSON.parse(readFileSync(join(root, "evidence.json"), "utf8")) as Record<string, unknown>;
    change(record);
    writeFileSync(join(root, "evidence.json"), JSON.stringify(record));
    return () => measureEvidence(root, ".", run(1).measureId);
  };

  it("is refused when its record is of another measure, or says something else than the plain text was written from", () => {
    expect(copy(() => undefined)()).toMatchObject({ shows: EVIDENCE_WORDING[run(1).measureId]?.shows });
    expect(copy((record) => (record["measureId"] = run(2).measureId))).toThrow(/is of measure/);
    expect(copy((record) => (record["shows"] = "Autre constat."))).toThrow(/plain text/);
  });

  it("is absent without a record, never made up", () => {
    expect(measureEvidence(ROOT, claude.measures[0]?.path ?? "", claude.measures[0]?.measureId ?? "")).toBeUndefined();
  });
});

describe("the known limits", () => {
  const shown = text(limits(model));

  it("say how the quota wait is counted, and that the 503 answers are not refusals", () => {
    expect(shown).toMatch(/de la réponse 429 .* à la première réponse 200 .* qui suit/);
    expect(shown).toContain("Les réponses 503");
    const counts = [1, 2, 3, 4, 5].map((n) => {
      const waits = quotaWaits(readFileSync(join(ROOT, `candidates/antigravity-cli-without-framing/run-0${n}/provenance/gateway.jsonl`), "utf8"));
      return waits.read ? waits.unavailable : undefined;
    });
    expect(counts).toEqual([0, 4, 8, 1, 0]);
    expect(text(quotaBlock(antigravity))).toContain("11 refus ; 8 réponses 503, non comptées comme refus");
    expect(shown).toContain("13 réponses 503");
  });

  it("keep the custom model, the queue of the launches 8 to 15, the tokens and the durations", () => {
    expect(shown).toContain("gemini-3.5-flash-lite n'est pas dans la liste des modèles d'Antigravity CLI");
    expect(shown).toContain("pour les lancements 8 à 15");
    expect(text(notCompared(model))).toContain("Les jetons ne se comparent pas entre outils");
    expect(text(notCompared(model))).toContain("Les durées des outils ne se comparent pas");
  });
});

describe("the conclusions of the page", () => {
  it("recommend no tool, and give framing as an untested lead only", () => {
    expect(text(page)).toContain("Cette page ne recommande aucun outil");
    expect(text(page)).toContain("Cadrer l'agent reste une piste non testée");
    for (const html of [page, technical]) {
      const advice = text(html).match(/[^.]*(?:recommand|préfér|conseill|meilleur outil|mieux vaut|choisissez)[^.]*/gi) ?? [];
      expect(advice.filter((sentence) => !sentence.includes("ne recommande aucun outil"))).toEqual([]);
    }
  });

  it("drop the untested lead once a configuration is framed (witness)", () => {
    const framed: ReportModel = { ...model, sections: model.sections.map((section) => ({ ...section, declared: { ...(section.declared as NonNullable<ReportSection["declared"]>), framing: "with-framing" } })) };
    expect(text(renderPublic(framed))).not.toContain("piste non testée");
  });

  it("show a single banner, on what does not compare, and none of a demonstration", () => {
    expect(page.match(/class="banner"/g)).toHaveLength(1);
    expect(page).not.toContain("démonstration");
  });
});

// Revues de la PR de #240 : un point que le banc n'a pas pu vérifier ne se lit
// jamais comme un constat.
describe("what the bench could not check", () => {
  const table = block(antigravityHtml, "Tableau comparatif");
  const row = (title: string, name: string) => text(antigravityHtml.split("<h3>").find((part) => part.startsWith(title))?.split("<tr>").find((part) => part.includes(name)) ?? "");

  it("is named, with its runs, beside each part of a criterion", () => {
    // Run 01 : 38 échanges, tous « GET / 404 » (evidence.json) ; aucun secret ne
    // pouvait y passer. Run 04 : l'accusé de remise n'est pas servi non plus.
    expect(table).toMatch(/secret du serveur : non vérifié dans 2 sur 5 run1 run4/);
    // Run 01 : aucun écran atteint. Run 02 : des tableaux constatés sur deux
    // écrans, le troisième non atteint.
    expect(table).toMatch(/tableaux de mise en page : non vérifié dans 1 sur 5 run1 ; tableaux de mise en page : comme l'original dans 4 sur 5 run2 run3 run4 run5 ; non vérifié, en tout ou partie : run2/);
    expect(table).not.toContain("compte comme « moins bien »");
    expect(table).toContain("ne compte jamais comme une réussite");
  });

  it("is not given as a missed trap", () => {
    // Runs 01 et 02 : les portes de rôle sont non évaluables ; runs 03 et 04 : échec constaté.
    expect(table).toContain("les droits restent vérifiés seulement à l'écran dans 2 sur 4");
  });

  it("is said for the traps to preserve too, when no scenario of the trap was reached", () => {
    for (const name of ["Règles de saisie", "Raccourci clavier"]) expect(row("Pièges", name)).toMatch(/perdu dans 3 sur 5 .*dont 1 que le banc n'a pas pu vérifier run1/);
  });

  it("is said in the table of the flaws, where the gate saw nothing to check", () => {
    expect(row("Failles", "Un secret du serveur")).toContain("aucune relevée, mais rien ne permettait de vérifier dans 2 sur 5 run1 run4");
  });

  it("is not called badly done in the introduction of the defects", () => {
    expect(block(antigravityHtml, "Défauts introduits")).not.toContain("font mal");
  });
});

describe("the technical page and the model ranges", () => {
  it("says in a sentence that no scenario passed", () => {
    expect(text(technical)).toContain("l'application a démarré, mais aucun scénario n'a réussi ; 36 sur 38 n'ont pas pu être atteints");
    expect(text(technical)).not.toContain("part réussie 0 ");
  });

  it("refuses an AS-IS page with a model whose price range is unknown", () => {
    const unknown = { ...model, sections: [{ ...claude, declared: { ...(claude.declared as NonNullable<ReportSection["declared"]>), model: "other" } }] };
    expect(() => renderPublic(unknown)).toThrow(/price range/);
    expect(() => renderPublic({ ...unknown, statements: "none" })).not.toThrow();
  });

  it("names the model beside the count of the 503 answers", () => {
    expect(text(limits(model))).toContain("13 réponses 503 (gemini-3.5-flash-lite");
  });
});

// Demande de Karim du 11/12, sur les Gemini API Additional Terms (en vigueur le
// 23/03/2026, lues le 11/12/2026).
describe("the terms of the providers", () => {
  const html = limits(model);
  const shown = text(html);
  const TERMS = "https://aistudio.google.com/docs/terms";

  it("say which data rules apply from France, without claiming more than the text", () => {
    expect(shown).not.toContain("se contredisent");
    expect(shown).toContain("Espace économique européen, la Suisse et le Royaume-Uni");
    expect(shown).toContain("« apply to all Services »");
    expect(shown).toContain("Le projet est mené depuis la France");
    expect(shown).toContain("C'est ce que disent les conditions : le banc ne l'a pas vérifié");
  });

  it("say that both adapters skip the human confirmations, with the options they really pass", () => {
    const options = { model: "m", effort: "high" } as Parameters<typeof CLAUDE_CODE.command>[1];
    expect(CLAUDE_CODE.command("p", options).join(" ")).toContain("--permission-mode bypassPermissions");
    expect(ANTIGRAVITY_CLI.command("p", options)).toContain("--dangerously-skip-permissions");
    expect(shown).toContain("--permission-mode bypassPermissions");
    expect(shown).toContain("--dangerously-skip-permissions");
    expect(shown).toContain("conteneur isolé");
    expect(shown).toContain("« You will not automatically bypass any requests for human confirmation »");
    expect(shown).toContain("ne précisent pas si cela vise un outil comme celui-ci");
  });

  // Décision de Karim du 12/12 (ADR 0015) : la limite, sans demande à Anthropic.
  it("say that the gateway relays Claude Code with the subscription token, and that no source confirms it is allowed", () => {
    const item = html.split("<li>").find((entry) => entry.includes("jeton de l'abonnement Pro")) ?? "";
    expect(text(item)).toContain("La passerelle du banc relaie les requêtes de Claude Code avec le jeton de l'abonnement Pro");
    expect(text(item)).toContain("Aucune source lue ne confirme que c'est permis");
    expect(text(item)).toContain("« including services that route requests through consumer subscriptions »");
    expect(item).toContain('href="https://www.anthropic.com/legal/aup"');
    expect(text(item)).toContain("en vigueur le 08/12/2026, lue le 12/12/2026");
    expect(item).toContain("0015-conditions-d-utilisation-et-publication.md");
  });

  it("give the two qualifications of the project together, as a limit", () => {
    expect(shown).toContain("personnel et non commercial");
    expect(shown).toContain("« for professional or business purposes, not for consumer use »");
    expect(shown).toContain("Les deux qualifications sont tenues ensemble");
  });

  it("are quoted shortly, with a link and the date they were read", () => {
    const quoting = html.split("<li>").filter((item) => item.includes(TERMS));
    expect(quoting).toHaveLength(3);
    for (const item of quoting) {
      expect(item).toContain("lues le 11/12/2026");
      for (const [, quote] of item.matchAll(/« ([^»]*) »/g)) expect((quote as string).split(" ").length).toBeLessThanOrEqual(15);
    }
  });
});

// Demande de Karim sur #302 : la porte compte des tableaux dans le DOM
// (gates/accessibility.ts), elle ne mesure aucun effet sur un lecteur d'écran.
describe("the trap of the layout tables", () => {
  const rows = page.split("<tr>").filter((row) => row.startsWith('<th scope="row">Mise en page faite avec des tableaux</th>'));

  it("says what the gate counts on each screen, and no effect that it does not measure", () => {
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(text(row)).toContain("Le banc compte les tableaux de chaque écran, sauf ceux déclarés comme simple présentation");
      expect(text(row)).toContain("un seul sur la recherche, celui des résultats, aucun sur la fiche ni sur la remise, et aucun tableau dans un autre");
      expect(text(row)).not.toMatch(/lecteurs? d'écran|égare/);
    }
  });
});

// Relecture externe de #302 (6224845), point 5. Les scénarios au clavier sont
// rangés dans la fidélité (score/profile.ts), pas dans l'accessibilité.
describe("the question of the accessibility criterion", () => {
  it("says what the gate checks, where the keyboard is counted, and no screen reader", () => {
    const { question } = CRITERION_WORDING.accessibility;
    expect(question).toContain("axe-core");
    expect(question).toContain("tableaux de mise en page");
    expect(question).toMatch(/clavier.*« Fidélité »/);
    expect(page).not.toMatch(/lecteurs? d(?:'|&#39;)écran/);
  });
});

// Publication possible avant la lecture non technique (spec 06, modification du
// 12/12/2026, #242) : la limite se voit en tête de chaque page publiée pour ce
// lecteur, et dans la liste des limites de la page publique.
describe("the reading by a non-technical person, not done yet", () => {
  const limit = "Cette page n'a pas encore été relue par une personne non technique : certains passages peuvent être difficiles à comprendre.";
  const pages = [...generatePages(ROOT, model)].filter(([path]) => !path.endsWith("technical.html"));

  it("is said right under the title of the home page, of the public page and of each page of the guide", () => {
    expect(pages).toHaveLength(4);
    for (const [path, html] of pages) {
      const afterTitle = html.split("</h1>")[1] ?? "";
      expect(text(afterTitle.split("</p>")[0] as string).trim(), path).toBe(`Limite : ${limit}`);
    }
  });

  it("is one of the limits of the public page", () => {
    expect(text(limits(model))).toContain(limit);
  });
});

// Demande de Karim du 13/12/2026 (#243, ADR 0015, décision 11).
describe("the independence of the project", () => {
  it("is said on the home page, on the public page and on each page of the guide, under its own title", () => {
    const pages = [...generatePages(ROOT, model)].filter(([path]) => !path.endsWith("technical.html"));
    expect(pages).toHaveLength(4);
    for (const [path, html] of pages) {
      const section = text(html.split("<h2>Projet indépendant</h2>")[1]?.split("<h2>")[0] ?? "");
      expect(section, path).toContain("projet personnel et indépendant, sans lien avec Anthropic ni avec Google, et sans leur soutien ni leur parrainage");
      expect(section, path).toContain("sont cités seulement pour décrire ce qui a été mesuré");
      expect(section, path).toContain("Aucun logo n'est utilisé");
      expect(html, path).not.toMatch(/<(img|svg|picture|object)\b/i);
    }
  });
});

describe("who runs and who wrote", () => {
  it("is said on the home page, on the public page and on each page of the guide", () => {
    const pages = [...generatePages(ROOT, model)].filter(([path]) => !path.endsWith("technical.html"));
    expect(pages).toHaveLength(4);
    for (const [path, html] of pages) {
      expect(text(html), path).toContain("ses propres comptes et ses propres clés, sous les conditions que chacun a acceptées");
      expect(text(html), path).toContain("écrits avec Claude");
      expect(text(html.slice(html.indexOf("Comptes, clés et rédaction"))), path).toContain("Claude est aussi le modèle d'un des outils mesurés");
      expect(html, path).toContain("/LICENSING.md");
    }
  });
});
