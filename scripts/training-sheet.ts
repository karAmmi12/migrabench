// Tickets fermés par une PR (#54, porté du perl de fiche-ticket.yml). Mots-clés
// de fermeture de GitHub : close, closes, closed, fix, fixes, fixed, resolve,
// resolves, resolved, en toute casse, suivis de « #N ». Comme GitHub, un
// mot-clé écrit dans du code ne compte pas (stripCode).
import { stripCode } from "./pr-body.ts";

const CLOSING_KEYWORD = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):? +#(\d+)/gi;

// Numéros des tickets fermés, chacun une fois, dans l'ordre croissant.
export function closedTickets(body: string): number[] {
  const numbers = [...stripCode(body).matchAll(CLOSING_KEYWORD)].map((match) => Number(match[1]));
  return [...new Set(numbers)].sort((a, b) => a - b);
}

// Modèle de la fiche, écrit dans .claude/skills/fiche-ticket/SKILL.md (#174) :
// ses sections de niveau 2, chacune une fois, dans cet ordre.
export const SHEET_SECTIONS = [
  "Objectif",
  "Notions à connaître",
  "Ce qui a été construit",
  "Les choix faits et pourquoi",
  "Difficultés rencontrées",
  "Leçons",
  "Vérifier soi-même",
  "Pour aller plus loin",
] as const;

// La matière du guide : décisions, erreurs rattrapées et leçons.
const REQUIRED_CONTENT: readonly string[] = ["Les choix faits et pourquoi", "Difficultés rencontrées", "Leçons"];

// Commentaire HTML qui commence sa ligne. Un `<!--` cité au milieu d'une ligne
// est du texte.
const HTML_COMMENT = /^[ \t]*<!--[\s\S]*?-->/gm;
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const SECTION = /^## +(.*?)\s*$/;
// Une ligne qui n'apporte aucun contenu : blanche, sous-titre ou puce nue.
const NO_CONTENT = /^\s*(?:#{3,}.*|[-*+])?\s*$/;

// Manquements d'une fiche au modèle, aucun si elle le suit.
export function sheetProblems(markdown: string, ticket: number): string[] {
  const lines = markdown.replace(HTML_COMMENT, "").split(/\r?\n/);
  const problems: string[] = [];
  const first = lines.find((line) => line.trim() !== "") ?? "";
  if (!new RegExp(`^# #${ticket} · \\S`).test(first)) {
    problems.push(`première ligne attendue : « # #${ticket} · <titre de l'issue> »`);
  }

  // Un titre écrit dans un bloc de code n'ouvre pas de section.
  const sections: { title: string; filled: boolean }[] = [];
  let fence: string | undefined;
  for (const line of lines) {
    // Un bloc se ferme sur sa marque seule, sans langage après elle.
    const [, marker, info = ""] = FENCE.exec(line) ?? [];
    if (fence === undefined) {
      const title = SECTION.exec(line)?.[1];
      if (title !== undefined) {
        sections.push({ title, filled: false });
        continue;
      }
      if (marker !== undefined) {
        fence = marker;
        continue;
      }
    } else if (marker?.startsWith(fence) && info.trim() === "") {
      fence = undefined;
      continue;
    }
    const current = sections.at(-1);
    if (current !== undefined && (fence !== undefined ? line.trim() !== "" : !NO_CONTENT.test(line))) current.filled = true;
  }

  const expected: readonly string[] = SHEET_SECTIONS;
  const titles = sections.map((section) => section.title);
  const missing = expected.filter((title) => !titles.includes(title));
  const unknown = titles.filter((title) => !expected.includes(title));
  problems.push(...missing.map((title) => `section « ## ${title} » absente`));
  problems.push(...unknown.map((title) => `section « ## ${title} » hors du modèle`));
  if (missing.length === 0 && unknown.length === 0 && titles.join("\n") !== expected.join("\n")) {
    problems.push(`sections attendues une fois chacune, dans cet ordre : ${expected.join(", ")}`);
  }
  for (const { title, filled } of sections) {
    if (!filled && REQUIRED_CONTENT.includes(title)) problems.push(`section « ## ${title} » vide`);
  }
  return problems;
}
