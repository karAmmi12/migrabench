// Job « Fiche de formation » : une PR qui ferme un ticket apporte sa fiche de
// formation docs/formation/journal/N-*.md, rédigée avec /fiche-ticket, qui
// suit le modèle, avec ses décisions, ses erreurs et ses leçons (#174). Lit le
// corps de la PR dans PR_BODY.
import { readdirSync, readFileSync } from "node:fs";
import { closedTickets, sheetProblems } from "./training-sheet.ts";

const JOURNAL = new URL("../docs/formation/journal/", import.meta.url);

// exitCode plutôt que exit() : la sortie, écrite dans un pipe en CI, n'est pas tronquée.
function fail(message: string): void {
  console.log(`::error::${message}`);
  process.exitCode = 1;
}

const tickets = closedTickets(process.env.PR_BODY ?? "");
if (tickets.length === 0) {
  console.log("Aucun ticket fermé par la PR : rien à vérifier.");
} else {
  const journal = readdirSync(JOURNAL);
  for (const ticket of tickets) {
    const sheets = journal.filter((name) => name.startsWith(`${ticket}-`) && name.endsWith(".md"));
    if (sheets.length === 0) {
      fail(`Fiche manquante pour #${ticket} : ajouter docs/formation/journal/${ticket}-<nom-court>.md (lancer /fiche-ticket).`);
    }
    for (const sheet of sheets) {
      const problems = sheetProblems(readFileSync(new URL(sheet, JOURNAL), "utf8"), ticket);
      if (problems.length === 0) console.log(`Fiche conforme pour #${ticket}.`);
      for (const problem of problems) fail(`Fiche ${sheet} : ${problem}.`);
    }
  }
}
