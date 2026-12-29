// Adresses des comptes de campagne (spec 06, « Compte de campagne » ; spec 07,
// modification du 29/12/2026 : les runs cadrés de Claude Code changent de
// compte). Une seule variable du shell porte toutes les adresses, séparées par
// des virgules : agent-run et les sondes les expurgent, `npm run site:scan`
// les cherche. Elles ne sont jamais écrites dans le dépôt ni affichées.
export const CAMPAIGN_ACCOUNT_VARIABLE = "MIGRABENCH_CAMPAIGN_ACCOUNT";
export const CAMPAIGN_ACCOUNT_LABEL = "<CAMPAIGN_ACCOUNT>";

// Partie locale non vide, `@`, domaine avec au moins un point et un TLD
// alphabétique. `@media` n'a pas de partie locale.
export const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const WHOLE_EMAIL = new RegExp(`^${EMAIL.source}$`);

/** Les adresses de la variable, une fois chacune ; vide si elle est absente. */
export function campaignAccounts(env: Readonly<Record<string, string | undefined>>): string[] {
  const value = env[CAMPAIGN_ACCOUNT_VARIABLE] ?? "";
  return value === "" ? [] : [...new Set(value.split(","))];
}

/**
 * Pourquoi la variable ne permet de chercher aucune adresse, ou pas toutes. Une
 * valeur mal séparée ne se trouverait dans aucun texte (#297, point 6). Le
 * message ne montre jamais la valeur : elle peut être une donnée personnelle.
 */
export function campaignAccountsProblem(env: Readonly<Record<string, string | undefined>>): "absent" | "malformed" | undefined {
  const accounts = campaignAccounts(env);
  if (accounts.length === 0) return "absent";
  return accounts.every((account) => WHOLE_EMAIL.test(account)) ? undefined : "malformed";
}
export const MALFORMED_ACCOUNTS = `${CAMPAIGN_ACCOUNT_VARIABLE} is not a list of email addresses separated by commas, without spaces`;

/** Chaque adresse et son étiquette, la même pour toutes : le journal ne dit pas quel compte. */
export function campaignAccountSecrets(env: Readonly<Record<string, string | undefined>>): { label: string; value: string }[] {
  return campaignAccounts(env).filter((value) => value !== "").map((value) => ({ label: CAMPAIGN_ACCOUNT_LABEL, value }));
}
