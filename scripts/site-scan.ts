// `npm run site:scan` : le scan de site/ avec tous ses motifs (#240,
// condition 5 de « GitHub Pages », spec de l'étape 6), à lancer sur la
// machine de la campagne avant de demander la publication. En plus des
// motifs fixes, que le test de CI applique aussi, il cherche le nom de la
// session (`os.userInfo()`) et l'adresse du compte de campagne, lue dans
// MIGRABENCH_CAMPAIGN_ACCOUNT : sans elle, ou avec une valeur qui n'est pas
// une adresse, il refuse, car le scan ne serait pas complet.
//
// Code 0 : aucun constat. Code 1 : un constat au moins, ou scan non
// évaluable. Un constat donne le fichier, la ligne et le motif, jamais la
// valeur trouvée.
import { userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { isEmailAddress, scanSite } from "../report/site-scan.ts";
import { CAMPAIGN_ACCOUNT_VARIABLE } from "../runner/agent-run/plan.ts";
import { ROOT } from "../shared/root.ts";

const files = (count: number) => `${count} file${count === 1 ? "" : "s"}`;

export function siteScanCommand(root: string, env: NodeJS.ProcessEnv, sessionName: string): { code: number; output: string[] } {
  const campaignAccount = env[CAMPAIGN_ACCOUNT_VARIABLE] ?? "";
  if (campaignAccount === "") return { code: 1, output: [`${CAMPAIGN_ACCOUNT_VARIABLE} is not set: the address of the campaign account cannot be looked for, the scan is not evaluable`] };
  // La valeur n'est jamais affichée : elle peut être une donnée personnelle.
  if (!isEmailAddress(campaignAccount)) return { code: 1, output: [`${CAMPAIGN_ACCOUNT_VARIABLE} is not an email address: the address of the campaign account cannot be looked for, the scan is not evaluable`] };
  const result = scanSite(root, { sessionName, campaignAccount });
  if (!result.evaluable) return { code: 1, output: [`site/ not evaluable: ${result.reason}`] };
  if (result.findings.length === 0) return { code: 0, output: [`site/: ${files(result.files)} read, no personal data and no secret (fixed patterns, session name, campaign account address)`] };
  return {
    code: 1,
    output: [
      `site/: ${result.findings.length} finding${result.findings.length === 1 ? "" : "s"} in ${files(result.files)} read`,
      ...result.findings.map(({ path, line, pattern, decoded }) => `${path}:${line} ${pattern}${decoded ? " (decoded once)" : ""}`),
    ],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { code, output } = siteScanCommand(ROOT, process.env, userInfo().username);
  for (const line of output) (code === 0 ? console.log : console.error)(line);
  process.exitCode = code;
}
