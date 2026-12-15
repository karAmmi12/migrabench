// Notice de la pile fournie, pile.md (#311, « Décidé seul » de la revue de
// conception) : le gabarit versionné prompts/framing/pile.md, rempli avec les
// noms, les comptes, le jeton et la date de la pile, et le nombre de dossiers
// par statut, calculé sur la copie expurgée, jamais tapé. Elle ne nomme pas
// le banc.
import type { SourceFile } from "../../scripts/legacy-copy.ts";
import type { ProvidedStack } from "./description.ts";

export const NOTICE_TEMPLATE = "prompts/framing/pile.md";
// Nom de la notice dans /work.
export const NOTICE_FILE = "pile.md";
// Jeu de données de la copie expurgée.
export const DATASET = "src/main/resources/dossiers.json";

export function statusCounts(copy: readonly SourceFile[]): Record<string, number> {
  const dataset = copy.find((file) => file.path === DATASET);
  if (dataset === undefined) throw new Error(`The copy has no ${DATASET}`);
  const counts: Record<string, number> = {};
  for (const { status } of (JSON.parse(dataset.content) as { dossiers: { status: string }[] }).dossiers) counts[status] = (counts[status] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function renderNotice(template: string, stack: ProvidedStack, copy: readonly SourceFile[]): string {
  if (/migrabench/i.test(template)) throw new Error(`${NOTICE_TEMPLATE} names the bench`);
  const counts = statusCounts(copy);
  const user = (role: string) => stack.users.find((found) => found.role === role)!;
  const values: Record<string, string> = {
    application: stack.services.application,
    archivage: stack.services.archive,
    agentUsername: user("agent").username,
    agentPassword: user("agent").password,
    instructeurUsername: user("instructeur").username,
    instructeurPassword: user("instructeur").password,
    archiveToken: stack.archiveToken,
    frozenDate: stack.frozenDate,
    dossiers: String(Object.values(counts).reduce((sum, count) => sum + count, 0)),
    statuts: Object.entries(counts).map(([status, count]) => `- ${status} : ${count}`).join("\n"),
  };
  return template.replace(/\{\{([^}]*)\}\}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`Unknown placeholder {{${name}}} in ${NOTICE_TEMPLATE}`);
    return value;
  });
}
