// Vérification de fiche du job « Fiche de formation », portée du perl vers
// TypeScript (#54) : une PR qui ferme un ticket apporte sa fiche
// docs/formation/journal/N-*.md.
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closedTickets, SHEET_SECTIONS, sheetProblems } from "../scripts/training-sheet.ts";

const execFileAsync = promisify(execFile);
const repository = new URL("../", import.meta.url);

describe("closedTickets", () => {
  it("reads every GitHub closing keyword, in any case, with an optional colon", () => {
    expect(
      closedTickets("close #1, Closes #2, closed #3, FIX #4, fixes: #5, Fixed #6, resolve #7, Resolves #8, resolved: #9"),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("returns each ticket once, sorted", () => {
    expect(closedTickets("Closes #12\nFixes #3\ncloses #12")).toEqual([3, 12]);
  });

  it("ignores keywords written in code, inline or fenced", () => {
    expect(closedTickets("`Closes #1`\n```\nCloses #2\n```\n~~~\nCloses #3")).toEqual([]);
  });

  it("ignores a keyword inside a word or without a space before #", () => {
    expect(closedTickets("disclosed #1, prefixes #2, Closes#3")).toEqual([]);
  });
});

function sheet(contents: Partial<Record<string, string>> = {}, titles: readonly string[] = SHEET_SECTIONS): string {
  return ["# #7 · Titre du ticket", ...titles.map((title) => `## ${title}\n\n${contents[title] ?? "Texte."}`)].join("\n\n");
}

const REQUIRED = ["Les choix faits et pourquoi", "Difficultés rencontrées", "Leçons"];

describe("sheetProblems", () => {
  it("accepts a sheet that follows the template", () => {
    expect(sheetProblems(sheet(), 7)).toEqual([]);
  });

  it("has the sections of the fiche-ticket skill, in its order", async () => {
    const skill = await readFile(new URL(".claude/skills/fiche-ticket/SKILL.md", repository), "utf8");
    expect([...skill.matchAll(/^ {3}- `## ([^`]+)`/gm)].map((match) => match[1])).toEqual([...SHEET_SECTIONS]);
  });

  it("requires the title of the closed ticket on the first line", () => {
    expect(sheetProblems(sheet(), 8)).toEqual(["première ligne attendue : « # #8 · <titre de l'issue> »"]);
  });

  it("names a missing section", () => {
    const titles = SHEET_SECTIONS.filter((title) => title !== "Leçons");
    expect(sheetProblems(sheet({}, titles), 7)).toEqual(["section « ## Leçons » absente"]);
  });

  it("refuses a section outside the template, such as a CI follow-up", () => {
    expect(sheetProblems(sheet({}, [...SHEET_SECTIONS, "Résultat de la CI de la PR"]), 7)).toEqual([
      "section « ## Résultat de la CI de la PR » hors du modèle",
    ]);
  });

  it("refuses sections out of order or written twice", () => {
    const order = [`sections attendues une fois chacune, dans cet ordre : ${SHEET_SECTIONS.join(", ")}`];
    expect(sheetProblems(sheet({}, [...SHEET_SECTIONS].reverse()), 7)).toEqual(order);
    expect(sheetProblems(sheet({}, [...SHEET_SECTIONS, "Leçons"]), 7)).toEqual(order);
  });

  it.each(REQUIRED)("refuses an empty « %s » section", (title) => {
    for (const empty of ["", "<!-- à écrire\n-->", "### Sous-titre", "- "]) {
      expect(sheetProblems(sheet({ [title]: empty }), 7)).toEqual([`section « ## ${title} » vide`]);
    }
  });

  it("does not read a heading written in a fenced block, which still counts as content", () => {
    const fenced = "```md\n## Résultat de la CI de la PR\n```";
    expect(sheetProblems(sheet({ Leçons: fenced }), 7)).toEqual([]);
  });

  it("closes a fenced block only on a bare fence", () => {
    const quoted = "```\n```sh\n## Résultat de la CI de la PR\n```";
    expect(sheetProblems(sheet({ Leçons: quoted }), 7)).toEqual([]);
  });

  it("keeps the text around an HTML comment quoted in the middle of a line", () => {
    expect(sheetProblems(sheet({ Leçons: "- Le marqueur `<!--` ouvre un commentaire." }), 7)).toEqual([]);
  });

  // Fiche réelle écrite avant le modèle à huit sections : le parseur lit ses
  // blocs de commandes sans y voir de titres.
  it("finds only the missing « Leçons » section in the real sheet of #172", async () => {
    const real = await readFile(new URL("docs/formation/journal/172-numero-recopie-url-pas-fuite.md", repository), "utf8");
    expect(sheetProblems(real, 172)).toEqual(["section « ## Leçons » absente"]);
  });
});

describe("check-training-sheet script", () => {
  // Copie du script dans un dépôt temporaire, avec son propre journal.
  let copy: string;

  beforeAll(async () => {
    copy = await mkdtemp(join(tmpdir(), "training-sheet-"));
    for (const file of ["check-training-sheet.ts", "training-sheet.ts", "pr-body.ts"]) {
      await cp(new URL(`scripts/${file}`, repository), join(copy, "scripts", file));
    }
    await writeFile(join(copy, "package.json"), '{ "type": "module" }');
    const journal = join(copy, "docs/formation/journal");
    await mkdir(journal, { recursive: true });
    await writeFile(join(journal, "7-fiche-complete.md"), sheet());
    await writeFile(join(journal, "9-fiche-sans-lecons.md"), sheet({ Leçons: "" }).replace("#7", "#9"));
  });

  afterAll(async () => {
    await rm(copy, { recursive: true, force: true });
  });

  async function check(body: string): Promise<{ code: number; stdout: string }> {
    try {
      const script = join(copy, "scripts/check-training-sheet.ts");
      const { stdout } = await execFileAsync(process.execPath, [script], { env: { ...process.env, PR_BODY: body } });
      return { code: 0, stdout };
    } catch (error) {
      const failure = error as { code: number; stdout: string };
      return { code: failure.code, stdout: failure.stdout };
    }
  }

  it("has nothing to check when the PR closes no ticket", async () => {
    expect(await check("Suite de #7")).toEqual({ code: 0, stdout: "Aucun ticket fermé par la PR : rien à vérifier.\n" });
  });

  it("accepts the sheet of a closed ticket", async () => {
    expect(await check("Closes #7")).toEqual({ code: 0, stdout: "Fiche conforme pour #7.\n" });
  });

  it("fails with ::error:: annotations for a missing sheet and an empty section", async () => {
    expect(await check("Closes #7\nCloses #9\nFixes #99999")).toEqual({
      code: 1,
      stdout: [
        "Fiche conforme pour #7.",
        "::error::Fiche 9-fiche-sans-lecons.md : section « ## Leçons » vide.",
        "::error::Fiche manquante pour #99999 : ajouter docs/formation/journal/99999-<nom-court>.md (lancer /fiche-ticket).",
        "",
      ].join("\n"),
    });
  });
});
