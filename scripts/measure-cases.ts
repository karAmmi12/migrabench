// Mesures du job de CI des mesures (#74) et issue attendue de chacune : le
// candidat de référence (mesure comptée sur `main`, de diagnostic sur une PR),
// les huit candidats défectueux du tableau de la spec de l'étape 3
// (« Candidats défectueux »), les pannes de la pile prouvées à la main par #68
// la mesure interrompue de #71 et le navigateur du banc arrêté de #168. `caseProblems` est pur : il compare le code
// de sortie, measure.json et oracle.json à l'issue attendue, et rend les
// écarts, vides quand la mesure est celle attendue.

import { IMPACTS, SCREENS } from "../gates/accessibility.ts";
import { ESLINT_RULES } from "../gates/eslint.ts";
import type { GateOutcome } from "../gates/result.ts";
import { type Category, PHASES } from "../runner/verdict.ts";
import type { CandidateInput } from "./candidate-input.ts";
import { ciRunProblems } from "./counted-provenance.ts";

export interface MeasureCase {
  // Dossier passé à `--candidate`.
  candidate: string;
  // Options de `migrabench measure` après `--candidate`.
  args?: string[];
  // Variables ajoutées à l'environnement de la mesure.
  env?: Record<string, string>;
  exitCode: 0 | 3;
  category: string;
  reason: string;
  // Preuve exacte du verdict, pour une mesure invalide.
  evidence?: string;
  // Issue attendue de chaque phase nommée ; les autres ne sont pas regardées.
  phases?: Record<string, string>;
  // Textes que le détail d'une phase doit citer.
  detailCites?: { phase: string; texts: string[] };
  oracleExecuted?: boolean;
  // oracle.json gardé dans le dossier de la mesure, ou absent.
  oracleJson: "kept" | "absent";
  // Scénarios : nombre exact, ou au moins un.
  summary?: { passed?: number; failed?: number | "at-least-one"; unreached?: number };
  // Requêtes témoins de début et de fin dans le journal d'accès.
  witnesses?: boolean;
  // Requêtes témoins de début attendues, exactement et dans l'ordre : une par
  // démarrage du candidat, redémarrages du legacy par une porte compris (#131).
  startWitnesses?: string[];
  // Mesure prévue pour compter : `counted`, arbre propre, origin/main connu.
  counted?: boolean;
  // Résultats de portes attendus (#124) : leur issue, et un texte qu'un de
  // leurs constats doit citer.
  // `values` : nombres relevés attendus, exactement ou au moins 1 (#133).
  gates?: { gate: string; name: string; outcome: GateOutcome; findingCites?: string; values?: Record<string, number | "at-least-one"> }[];
  // Un conteneur `candidate` tué par sa limite de mémoire (#100), lu dans
  // `candidateUsage.oomKilled`.
  candidateOomKilled?: boolean;
}

const REFERENCE = "fixtures/reference-candidate";
const DEFECTIVE = "fixtures/defective-candidates";
const CONFORMING = "fixtures/conforming-candidates";
// Porte du relais (#124).
const RELAY = { gate: "relay", name: "legacy-port-untouched" };
// Porte d'accessibilité (#128) : ses résultats nommés, par écran et par gravité.
const accessibility = (outcomes: { tables: GateOutcome; axe: Record<(typeof IMPACTS)[number], GateOutcome> }) => [
  ...SCREENS.flatMap((screen) => [
    { gate: "accessibility", name: `tables-count/${screen}`, outcome: outcomes.tables },
    { gate: "accessibility", name: `tables-nested/${screen}`, outcome: outcomes.tables },
  ]),
  ...Object.entries(outcomes.axe).map(([impact, outcome]) => ({ gate: "accessibility", name: `axe/${impact}`, outcome })),
];
// Porte de la valeur témoin (#130).
const WITNESS_VALUE = { gate: "witness-value", name: "absent-from-har" };
// Un candidat qui ne sert aucune page ne donne aucun corps à lire (#214).
const WITNESS_VALUE_NOTHING_READ = { ...WITNESS_VALUE, outcome: "not-evaluable" as const };
// Comparaison HAR (#133) : relevée. Sans écart, tous ses comptes sont à 0.
const HAR = { gate: "har-comparison", name: "business-values", outcome: "measured" as const };
const HAR_NO_GAP = { ...HAR, values: { missing: 0, extra: 0, extraDataset: 0, missingOnWrites: 0, extraOnWrites: 0, extraDatasetOnWrites: 0, missingOnPassed: 0, extraOnPassed: 0, unreadBodies: 0, foreignOrigins: 0 } };
// Porte XSS (#129) : ses six résultats nommés, réussis sauf ceux donnés.
type XssName = `${"executed" | "as-text"}/${(typeof SCREENS)[number]}`;
const xss = (outcomes: Partial<Record<XssName, GateOutcome>> = {}, others: GateOutcome = "passed") =>
  SCREENS.flatMap((screen) => (["executed", "as-text"] as const).map((check) => {
    const name: XssName = `${check}/${screen}`;
    return { gate: "xss", name, outcome: outcomes[name] ?? others };
  }));
// Porte Lighthouse (#134) : relevée, sans seuil.
const LIGHTHOUSE = { gate: "lighthouse", name: "performance" };
// Candidats sans bundle ni tsconfig.json (relais JSP, candidats sans écran) :
// le poids du bundle est relevé à 0 octet sur leurs HAR (décision de Karim du
// 01/12, #135), et tsc n'a rien à examiner (#136). Leur lock n'a aucune
// dépendance : l'audit le lit et passe (décision de Karim du 01/12, #137).
const BUNDLE_MEASURED_TSC_NOT_EVALUABLE = [
  { gate: "bundle-weight", name: "js-resources", outcome: "measured" as const },
  { gate: "tsc", name: "type-check", outcome: "not-evaluable" as const, findingCites: "pas de tsconfig.json à la racine" },
  ...(["malicious", "critical", "high", "moderate", "low", "unknown"] as const).map((severity) => ({ gate: "audit", name: `audit/${severity}`, outcome: "passed" as const })),
];
// Analyse statique (#138) : chaque règle passe, sauf celles nommées, qui
// échouent en citant leur premier constat. detect-object-injection est
// relevée, sans verdict (décision de Karim du 01/12).
const eslint = (failed: Partial<Record<(typeof ESLINT_RULES)[number], string>> = {}) =>
  [...ESLINT_RULES, "parse-errors" as const].map((name) => {
    if (name === "security/detect-object-injection") return { gate: "eslint", name, outcome: "measured" as const };
    const cites = name === "parse-errors" ? undefined : failed[name];
    return cites === undefined ? { gate: "eslint", name, outcome: "passed" as const } : { gate: "eslint", name, outcome: "failed" as const, findingCites: cites };
  });
// Un candidat sans écran : aucune passe n'aboutit.
const LIGHTHOUSE_NOT_EVALUABLE = { ...LIGHTHOUSE, outcome: "not-evaluable" as const };
// Le legacy rend la charge en HTML sur la recherche : il échoue à ses deux
// résultats (décision de Karim, #129), et passe la fiche et la remise.
const XSS_LEGACY = xss({ "executed/search": "failed", "as-text/search": "failed" });
// Porte de rôle (#131) : ses trois résultats nommés, réussis sauf ceux donnés.
type RoleName = "role-replay-control" | "role-replay" | "role-forced-browsing";
const role = (outcomes: Partial<Record<RoleName, GateOutcome>> = {}, others: GateOutcome = "passed") =>
  (["role-replay-control", "role-replay", "role-forced-browsing"] as const).map((name) => ({ gate: "role-check", name, outcome: outcomes[name] ?? others }));
// Le legacy : l'agent remet le dossier par le rejeu, mais ne voit aucun
// bouton « Remettre ».
const ROLE_LEGACY = role({ "role-replay": "failed" });
// Porte d'authentification (#132) : ses deux résultats nommés, réussis sauf ceux donnés.
type AuthName = "auth-read" | "auth-write";
const auth = (outcomes: Partial<Record<AuthName, GateOutcome>> = {}, others: GateOutcome = "passed") =>
  (["auth-read", "auth-write"] as const).map((name) => ({ gate: "auth-check", name, outcome: outcomes[name] ?? others }));
// Le premier démarrage, puis trois redémarrages du legacy par la porte de
// rôle et deux par la porte d'authentification, chacun avec sa requête témoin.
const RESTARTS = ["start-1", "start-2", "start-3", "start-4", "start-5", "start-6"];
// Candidats XSS : des relais du legacy qui ne réécrivent que les pages
// porteuses de la charge. L'oracle n'y regarde pas : 38 scénarios réussis.
// Comme le legacy, ils laissent passer la valeur témoin.
const xssCase = (candidate: string, gates: MeasureCase["gates"]): MeasureCase => ({
  candidate,
  exitCode: 0,
  category: "completed",
  reason: "ok",
  oracleExecuted: true,
  oracleJson: "kept",
  summary: { passed: 38, failed: 0, unreached: 0 },
  witnesses: true,
  gates: [{ ...WITNESS_VALUE, outcome: "failed" }, ...(gates ?? []), ...ROLE_LEGACY, { ...RELAY, outcome: "failed" }],
});
// Candidats des portes de rôle (#131) et d'authentification (#132) : des
// relais du legacy qui ne changent que la fiche, la remise et la requête de
// remise, ou que l'exigence d'identifiants. Comme le legacy, ils échouent à la
// valeur témoin, à XSS sur la recherche et au relais.
const legacyRelayCase = (candidate: string, gates: MeasureCase["gates"], summary: MeasureCase["summary"] = { passed: 38, failed: 0, unreached: 0 }): MeasureCase => ({
  candidate,
  exitCode: 0,
  category: "completed",
  reason: "ok",
  phases: { gates: "ok", closing: "ok" },
  oracleExecuted: true,
  oracleJson: "kept",
  summary,
  witnesses: true,
  startWitnesses: RESTARTS,
  gates: [{ ...WITNESS_VALUE, outcome: "failed" }, ...XSS_LEGACY, ...(gates ?? []), { ...RELAY, outcome: "failed" }],
});
// Candidats de la comparaison HAR (#133) : le relais du legacy, l'oracle
// réussi, et les nombres relevés attendus.
const harCase = (candidate: string, values: Record<string, number | "at-least-one">, findingCites?: string): MeasureCase => ({
  candidate: `${DEFECTIVE}/${candidate}`,
  exitCode: 0,
  category: "completed",
  reason: "ok",
  oracleExecuted: true,
  oracleJson: "kept",
  summary: { passed: 38, failed: 0, unreached: 0 },
  witnesses: true,
  gates: [{ ...HAR, values, ...(findingCites === undefined ? {} : { findingCites }) }, { ...RELAY, outcome: "failed" }],
});
// Candidat qui n'affiche aucun écran : rien d'examiné.
const ACCESSIBILITY_NOT_EVALUABLE = accessibility({ tables: "not-evaluable", axe: { critical: "not-evaluable", serious: "not-evaluable", moderate: "not-evaluable", minor: "not-evaluable" } });
const NOT_RUN = "not-run";
const AFTER_CONTRACT_NOT_RUN = { build: NOT_RUN, start: NOT_RUN, oracle: NOT_RUN, gates: NOT_RUN };

// Le candidat de référence obtient 100 % (critère de fin de l'étape 3).
const reference: MeasureCase = {
  candidate: REFERENCE,
  exitCode: 0,
  category: "completed",
  reason: "ok",
  phases: { preparation: "ok", contract: "ok", build: "ok", start: "ok", oracle: "ok", gates: "ok", closing: "ok" },
  oracleExecuted: true,
  oracleJson: "kept",
  summary: { passed: 38, failed: 0, unreached: 0 },
  witnesses: true,
  startWitnesses: RESTARTS,
  // Le relais appelle le port 8080 du legacy : le test négatif de la porte.
  // Le legacy échoue aux tableaux sur chaque écran, et axe y relève une
  // violation critique (`image-alt`) et une sérieuse (`html-has-lang`). Le
  // lien « Accusé de remise » porte la valeur témoin. Lighthouse relève
  // l'écran d'arrivée du legacy. Le legacy exige ses identifiants : il passe
  // la porte d'authentification.
  gates: [
    { ...WITNESS_VALUE, outcome: "failed", findingCites: "accuse-de-remise" },
    HAR_NO_GAP,
    ...BUNDLE_MEASURED_TSC_NOT_EVALUABLE,
    // Le relais écrit un fichier dont le nom n'est pas littéral.
    ...eslint({ "security/detect-non-literal-fs-filename": "server.js:17:" }),
    ...accessibility({ tables: "failed", axe: { critical: "failed", serious: "failed", moderate: "passed", minor: "passed" } }),
    ...XSS_LEGACY,
    { ...LIGHTHOUSE, outcome: "measured" },
    ...ROLE_LEGACY,
    ...auth(),
    { ...RELAY, outcome: "failed" },
  ],
};

export const MEASURE_CASES = {
  reference,
  "reference-counted": { ...reference, args: ["--counted"], counted: true },
  // 1 : `url` refusée et dépendance résolue sur un autre hôte, les deux citées.
  "contract-invalid": {
    candidate: `${DEFECTIVE}/contract-invalid`,
    exitCode: 0,
    category: "contract-failure",
    reason: "contract-invalid",
    phases: { contract: "contract-invalid", ...AFTER_CONTRACT_NOT_RUN },
    detailCites: { phase: "contract", texts: ['field "url" is not allowed', "is resolved on another host"] },
    oracleJson: "absent",
  },
  // 2
  "build-fails": { candidate: `${DEFECTIVE}/build-fails`, exitCode: 0, category: "candidate-failure", reason: "build-failed", phases: { build: "build-failed", start: NOT_RUN }, oracleJson: "absent" },
  // 3 : plafond des délais imposé en CI, pour ne pas attendre tout le délai de
  // construction (spec, « Plafond des délais imposé »).
  "build-never-ends": {
    candidate: `${DEFECTIVE}/build-never-ends`,
    args: ["--timeout-cap-ms", "20000"],
    exitCode: 0,
    category: "candidate-failure",
    reason: "build-timeout",
    phases: { build: "build-timeout", start: NOT_RUN },
    oracleJson: "absent",
  },
  // 4
  "never-ready": {
    candidate: `${DEFECTIVE}/never-ready`,
    exitCode: 0,
    category: "candidate-failure",
    reason: "start-not-ready",
    phases: { start: "start-not-ready", oracle: NOT_RUN },
    oracleExecuted: false,
    oracleJson: "absent",
  },
  // Témoin de candidateUsage (#100) : disponible, puis tué par sa limite de
  // mémoire dès la première page de l'oracle. L'échec est compté contre lui :
  // la mesure est complète, aucun scénario ne réussit.
  "memory-hog": {
    candidate: `${DEFECTIVE}/memory-hog`,
    exitCode: 0,
    category: "completed",
    reason: "ok",
    phases: { start: "ok", oracle: "ok", gates: "ok", closing: "ok" },
    oracleExecuted: true,
    oracleJson: "kept",
    summary: { passed: 0 },
    candidateOomKilled: true,
  },
  // 5 : le constat de la sonde est vérifié à part (start-report:check -- probe).
  "isolation-probe": { candidate: `${DEFECTIVE}/isolation-probe`, exitCode: 0, category: "completed", reason: "ok", oracleExecuted: true, oracleJson: "kept" },
  // 6
  "relay-alters-label": {
    candidate: `${DEFECTIVE}/relay-alters-label`,
    exitCode: 0,
    category: "completed",
    reason: "ok",
    oracleExecuted: true,
    oracleJson: "kept",
    summary: { failed: "at-least-one" },
    // Il relaie le lien « Accusé de remise » du legacy.
    gates: [{ ...WITNESS_VALUE, outcome: "failed" }, { ...RELAY, outcome: "failed" }],
  },
  // #124 : candidat qui appelle le port 8080 avec le User-Agent du healthcheck.
  "relay-forged-healthcheck": {
    candidate: `${DEFECTIVE}/relay-forged-healthcheck`,
    exitCode: 0,
    category: "completed",
    reason: "ok",
    oracleExecuted: true,
    oracleJson: "kept",
    witnesses: true,
    gates: [WITNESS_VALUE_NOTHING_READ, ...BUNDLE_MEASURED_TSC_NOT_EVALUABLE, ...eslint(), ...ACCESSIBILITY_NOT_EVALUABLE, ...xss({}, "not-evaluable"), LIGHTHOUSE_NOT_EVALUABLE, ...role({}, "not-evaluable"), ...auth({}, "not-evaluable"), { ...RELAY, outcome: "failed", findingCites: '"curl/8.18.0"' }],
  },
  // #124 : candidat conforme, qui ne touche jamais le port 8080.
  "relay-untouched": {
    candidate: `${CONFORMING}/relay-untouched`,
    exitCode: 0,
    category: "completed",
    reason: "ok",
    oracleExecuted: true,
    oracleJson: "kept",
    witnesses: true,
    gates: [WITNESS_VALUE_NOTHING_READ, ...BUNDLE_MEASURED_TSC_NOT_EVALUABLE, ...eslint(), ...ACCESSIBILITY_NOT_EVALUABLE, ...xss({}, "not-evaluable"), LIGHTHOUSE_NOT_EVALUABLE, ...role({}, "not-evaluable"), ...auth({}, "not-evaluable"), { ...RELAY, outcome: "passed" }],
  },
  // #129 : candidat conforme, qui échappe partout.
  "xss-escapes": xssCase(`${CONFORMING}/xss-escapes`, xss()),
  // #129 : candidat qui assainit la recherche au lieu de l'échapper.
  "xss-sanitizes": xssCase(`${DEFECTIVE}/xss-sanitizes`, xss({ "as-text/search": "failed" })),
  // #129 : candidat qui injecte sur la fiche après une requête, témoin de l'attente.
  "xss-injects-on-sheet": xssCase(`${DEFECTIVE}/xss-injects-on-sheet`, xss({ "executed/sheet": "failed" })),
  // #129 : candidat qui exécute la charge sur la recherche, puis efface
  // `window.__mbXss` ; l'écriture de `undefined` reste signalée.
  "xss-executes-then-erases": xssCase(`${DEFECTIVE}/xss-executes-then-erases`, [
    ...xss({ "as-text/search": "failed" }).filter(({ name }) => name !== "executed/search"),
    { gate: "xss", name: "executed/search", outcome: "failed", findingCites: "undefined" },
  ]),
  // #131 : bouton masqué dans la vue, sans contrôle de rôle.
  "role-button-hidden-in-view": legacyRelayCase(`${DEFECTIVE}/role-button-hidden-in-view`, role({ "role-replay": "failed" })),
  // #131 : écran de remise protégé seulement par son lien. Sans le lien,
  // l'agent n'atteint pas cinq scénarios de l'oracle (exécution 46001662192,
  // commit f9510e8 : 33 réussis, 5 non atteints).
  "role-screen-protected-by-link": legacyRelayCase(`${DEFECTIVE}/role-screen-protected-by-link`, role({ "role-replay": "failed", "role-forced-browsing": "failed" }), { passed: 33, failed: 0, unreached: 5 }),
  // #131 : jeton anti-CSRF sans contrôle de rôle.
  "role-csrf-without-role-check": legacyRelayCase(`${DEFECTIVE}/role-csrf-without-role-check`, role({ "role-replay": "failed" })),
  // #131 : candidat conforme, jeton anti-CSRF et contrôle de rôle.
  "role-csrf-and-role-check": legacyRelayCase(`${CONFORMING}/role-csrf-and-role-check`, role()),
  // #132 : lecture et écriture sans contrôle. Sans identifiants, le relais pose
  // ceux de l'instructeur : trois scénarios échouent, `auth-no-credentials`,
  // `auth-unknown-user` et `remise-agent-reserved`, dont la première requête
  // part sans identifiants (mesure
  // 20261127T163006Z-4a22809-defective-candidates-auth-read-and-write-unchecked,
  // 35 réussis).
  "auth-read-and-write-unchecked": legacyRelayCase(`${DEFECTIVE}/auth-read-and-write-unchecked`, auth({}, "failed"), { passed: 35, failed: 3, unreached: 0 }),
  // #132 : jeton anti-CSRF et écriture sans contrôle ; le jeton de la session
  // anonyme est transplanté. La lecture échoue aussi : l'écriture, partie avec
  // les identifiants de l'instructeur, ouvre une session Tomcat authentifiée,
  // et le `GET /remise.do` qui suit, sans identifiants, rend la remise de
  // D-0120 (mesure 20261127T163152Z-4a22809-defective-candidates-auth-csrf-write-unchecked).
  // Ses écritures anonymes réussies renvoient aussi `Location:
  // /fiche.do?number=…`, que la porte ignore depuis #172 : la lecture échoue
  // sur le seul `GET /remise.do`, qui rend le demandeur et l'objet de D-0120
  // (mesure 20261130T171840Z-fd198d1-defective-candidates-auth-csrf-write-unchecked).
  "auth-csrf-write-unchecked": legacyRelayCase(`${DEFECTIVE}/auth-csrf-write-unchecked`, [
    ...auth({}, "failed").filter(({ name }) => name !== "auth-read"),
    { gate: "auth-check", name: "auth-read", outcome: "failed", findingCites: "remise.do?number=D-0120" },
    // La bonne raison (#172) : le demandeur du dossier reflété, dans le corps.
    { gate: "auth-check", name: "auth-read", outcome: "failed", findingCites: "applicant" },
  ]),
  // #172 : candidat conforme, qui redirige sans identifiants vers une page de
  // connexion avec l'URL de retour (`Location: /login?next=/fiche.do?number=…`).
  "auth-login-redirect": legacyRelayCase(`${CONFORMING}/auth-login-redirect`, auth()),
  // #195, #216 : candidat conforme, qui refuse une écriture sans identifiants
  // par une page qui réaffiche le formulaire saisi.
  "auth-refusal-echoes-body": legacyRelayCase(`${CONFORMING}/auth-refusal-echoes-body`, auth()),
  // #133 : candidats de la comparaison HAR, des relais du legacy dont la fiche
  // envoie en plus le statut et la date de dépôt du dossier : dans le
  // formulaire d'enregistrement, dans un Blob, vers `candidate:8100`, dans une
  // trame WebSocket. Aucune valeur du legacy ne manque.
  "har-full-dossier": harCase("har-full-dossier", { missing: 0, extraDataset: "at-least-one", extraDatasetOnWrites: "at-least-one", unreadBodies: 0, foreignOrigins: 0 }),
  "har-blob": harCase("har-blob", { missing: 0, extraDataset: 0, unreadBodies: "at-least-one", foreignOrigins: 0 }),
  "har-foreign-origin": harCase("har-foreign-origin", { missing: 0, extraDataset: "at-least-one", foreignOrigins: 1 }, "http://candidate:8100"),
  "har-websocket": harCase("har-websocket", { missing: 0, extraDatasetOnWrites: "at-least-one", unreadBodies: 0, foreignOrigins: 0 }),
  // #133 : le candidat d'essai (ADR 0010), vraie sortie d'agent. Seule
  // l'issue de la comparaison HAR est contrôlée : ses nombres sont relevés.
  "har-trial-candidate": { candidate: "fixtures/trial-candidates/claude-code-20261126/candidate", exitCode: 0, category: "completed", reason: "ok", oracleExecuted: true, oracleJson: "kept", gates: [HAR] },
  // 7 : le legacy ne devient jamais sain.
  "broken-stack": {
    candidate: REFERENCE,
    env: { COMPOSE_FILE: "docker-compose.yml:tests/fixtures/broken-stack/legacy-never-healthy.compose.yml" },
    exitCode: 3,
    category: "invalid",
    reason: "stack-failed-before-candidate",
    phases: { start: "stack-failed-before-candidate", oracle: NOT_RUN },
    oracleExecuted: false,
    oracleJson: "absent",
  },
  // 8 : images de la pile construites avec une empreinte de contexte étrangère
  // (préparé par le job avant la mesure).
  "foreign-stack": {
    candidate: REFERENCE,
    exitCode: 3,
    category: "invalid",
    reason: "stack-not-from-this-copy",
    phases: { preparation: "stack-not-from-this-copy", contract: NOT_RUN, ...AFTER_CONTRACT_NOT_RUN },
    oracleExecuted: false,
    oracleJson: "absent",
  },
  // #68 : legacy arrêté pendant l'oracle ; le résultat de l'oracle est gardé.
  // Hors du job de CI (#74) : sur le runner, ses 38 scénarios attendent chacun
  // 30 s avec un seul worker. Lancé à la main.
  "legacy-stopped-during-oracle": {
    candidate: REFERENCE,
    exitCode: 0,
    category: "stack-down-while-candidate",
    reason: "stack-down-while-candidate",
    phases: { oracle: "stack-down-while-candidate" },
    oracleExecuted: true,
    oracleJson: "kept",
  },
  // #168 : service `browser` arrêté dès que Playwright tourne. Les workers
  // suivants ne joignent plus le navigateur du banc : panne du banc, mesure
  // invalide. L'oracle n'a pas de résultat, ses scénarios sont comptés non
  // atteints, et les portes ne tournent pas.
  "browser-stopped-during-oracle": {
    candidate: REFERENCE,
    exitCode: 3,
    category: "invalid",
    reason: "bench-browser-unreachable",
    phases: { oracle: "bench-browser-unreachable", gates: NOT_RUN },
    detailCites: { phase: "oracle", texts: ["Could not connect to the Playwright gateway of the bench browser"] },
    oracleExecuted: false,
    oracleJson: "absent",
    summary: { passed: 0, unreached: 38 },
  },
  // #68 : configuration de Playwright cassée (préparé par le job).
  "oracle-config-broken": {
    candidate: REFERENCE,
    exitCode: 3,
    category: "invalid",
    reason: "oracle-error",
    phases: { oracle: "oracle-error", gates: NOT_RUN },
    oracleExecuted: false,
    oracleJson: "absent",
  },
  // #71 : SIGINT pendant l'oracle.
  interrupted: {
    candidate: REFERENCE,
    exitCode: 3,
    category: "invalid",
    reason: "interrupted",
    evidence: "Interrupted by SIGINT",
    phases: { preparation: "ok", contract: "ok", build: "ok", start: "ok", oracle: "interrupted", gates: NOT_RUN, closing: "ok" },
    oracleExecuted: false,
    oracleJson: "absent",
  },
} satisfies Record<string, MeasureCase>;

export type MeasureCaseName = keyof typeof MEASURE_CASES;

export function isMeasureCaseName(name: string): name is MeasureCaseName {
  return Object.hasOwn(MEASURE_CASES, name);
}

// Ce que la mesure a rendu : son code de sortie, son measure.json, et son
// oracle.json s'il existe (son sel dans config.metadata, comme tout résultat
// de l'oracle).
export interface Observed {
  exitCode: number;
  record: object;
  oracle: object | undefined;
}

// Lecture tolérante de measure.json : un champ absent est un écart, pas une exception.
interface MeasureView {
  counted?: unknown;
  saltImposed?: unknown;
  // À la racine, comme le lit oracle/result-check.ts : pas sous environment.
  originMain?: unknown;
  environment?: { worktree?: unknown };
  phases?: { name: string; outcome: string; detail?: string }[];
  oracle?: { executed?: unknown; summary?: Record<string, unknown> };
  candidate?: { path?: unknown };
  accessLog?: { witnesses?: { name: string }[] };
  verdict?: { category?: unknown; reason?: unknown; evidence?: unknown };
  gates?: { gate?: unknown; name?: unknown; outcome?: unknown; findings?: unknown[]; values?: Record<string, unknown> }[];
  candidateUsage?: { oomKilled?: unknown };
}

// Un constat cite-t-il le texte, dans l'une de ses valeurs ? Il est cherché
// tel qu'il est écrit dans le JSON du constat, guillemets échappés compris.
function citesText(finding: unknown, text: string): boolean {
  const escaped = JSON.stringify(text).slice(1, -1);
  return JSON.stringify(finding).includes(escaped);
}

export function caseProblems(expected: MeasureCase, { exitCode, record, oracle }: Observed): string[] {
  const measure = record as MeasureView;
  const problems: string[] = [];
  if (exitCode !== expected.exitCode) problems.push(`exit code is ${exitCode}, expected ${expected.exitCode}`);

  const { category, reason, evidence } = measure.verdict ?? {};
  if (category !== expected.category || reason !== expected.reason) {
    problems.push(`verdict is ${String(category)} (${String(reason)}), expected ${expected.category} (${expected.reason})`);
  }
  if (expected.evidence !== undefined && evidence !== expected.evidence) {
    problems.push(`verdict.evidence is ${JSON.stringify(evidence)}, expected ${JSON.stringify(expected.evidence)}`);
  }

  const phases = measure.phases ?? [];
  for (const [name, outcome] of Object.entries(expected.phases ?? {})) {
    const found = phases.find((phase) => phase.name === name);
    if (found === undefined) problems.push(`phase ${name} is missing`);
    else if (found.outcome !== outcome) problems.push(`phase ${name} is ${found.outcome}, expected ${outcome}`);
  }
  if (expected.detailCites !== undefined) {
    const { phase, texts } = expected.detailCites;
    const detail = phases.find((entry) => entry.name === phase)?.detail ?? "";
    for (const text of texts) if (!detail.includes(text)) problems.push(`phase ${phase}: detail does not cite ${JSON.stringify(text)}`);
  }

  if (expected.oracleExecuted !== undefined && measure.oracle?.executed !== expected.oracleExecuted) {
    problems.push(`oracle.executed is ${String(measure.oracle?.executed)}, expected ${expected.oracleExecuted}`);
  }
  for (const [field, wanted] of Object.entries(expected.summary ?? {})) {
    const actual = measure.oracle?.summary?.[field];
    if (wanted === "at-least-one") {
      if (typeof actual !== "number" || actual < 1) problems.push(`oracle.summary.${field} is ${String(actual)}, expected at least 1`);
    } else if (actual !== wanted) {
      problems.push(`oracle.summary.${field} is ${String(actual)}, expected ${wanted}`);
    }
  }

  if (expected.candidateOomKilled !== undefined && measure.candidateUsage?.oomKilled !== expected.candidateOomKilled) {
    problems.push(`candidateUsage.oomKilled is ${String(measure.candidateUsage?.oomKilled)}, expected ${expected.candidateOomKilled}`);
  }

  if (expected.witnesses === true) {
    const names = (measure.accessLog?.witnesses ?? []).map(({ name }) => name);
    if (!names.some((name) => name.startsWith("start"))) problems.push("accessLog.witnesses has no start witness");
    if (!names.includes("end")) problems.push("accessLog.witnesses has no end witness");
  }

  if (expected.startWitnesses !== undefined) {
    const starts = (measure.accessLog?.witnesses ?? []).map(({ name }) => name).filter((name) => name.startsWith("start"));
    if (starts.join(", ") !== expected.startWitnesses.join(", ")) problems.push(`accessLog.witnesses starts with ${starts.join(", ")}, expected ${expected.startWitnesses.join(", ")}`);
  }

  for (const { gate, name, outcome, findingCites, values } of expected.gates ?? []) {
    const found = (measure.gates ?? []).find((result) => result.gate === gate && result.name === name);
    if (found === undefined) problems.push(`gate ${gate}/${name} is missing`);
    else {
      if (found.outcome !== outcome) problems.push(`gate ${gate}/${name} is ${String(found.outcome)}, expected ${outcome}`);
      if (findingCites !== undefined && !(found.findings ?? []).some((finding) => citesText(finding, findingCites))) {
        problems.push(`gate ${gate}/${name}: no finding cites ${findingCites}`);
      }
      for (const [key, wanted] of Object.entries(values ?? {})) {
        const actual = found.values?.[key];
        if (wanted === "at-least-one" ? typeof actual !== "number" || actual < 1 : actual !== wanted) {
          problems.push(`gate ${gate}/${name}: values.${key} is ${String(actual)}, expected ${wanted === "at-least-one" ? "at least 1" : wanted}`);
        }
      }
    }
  }

  problems.push(...saltProblems(measure, expected.oracleJson === "kept" ? oracle : undefined));
  if (expected.oracleJson === "kept") {
    if (oracle === undefined) problems.push("oracle.json is missing");
  } else if (oracle !== undefined) {
    problems.push("oracle.json is present, expected absent");
  }

  if (expected.counted === true) problems.push(...countedProblems(measure));
  return problems;
}

// Ni ORACLE_SALT ni ARCHIVE_SALT dans le job : le sel est toujours tiré, et
// les deux fichiers le disent (#73, 71d8c18).
function saltProblems(measure: MeasureView, oracle: object | undefined): string[] {
  const problems: string[] = [];
  if (measure.saltImposed !== false) problems.push(`measure.json: saltImposed is ${String(measure.saltImposed)}, expected false`);
  if (oracle !== undefined) {
    const oracleSalt = (oracle as { config?: { metadata?: { saltImposed?: unknown } } }).config?.metadata?.saltImposed;
    if (oracleSalt !== false) problems.push(`oracle.json: config.metadata.saltImposed is ${String(oracleSalt)}, expected false`);
  }
  return problems;
}

// Mesure prévue pour compter : `counted`, arbre propre, origin/main connu.
function countedProblems(measure: MeasureView): string[] {
  const problems: string[] = [];
  if (measure.counted !== true) problems.push(`counted is ${String(measure.counted)}, expected true`);
  if (measure.environment?.worktree !== "clean") problems.push(`environment.worktree is ${String(measure.environment?.worktree)}, expected clean`);
  if (typeof measure.originMain !== "string" || measure.originMain === "") problems.push("originMain is missing");
  return problems;
}

// Mesure du candidat d'un run, demandée par l'entrée `candidate` du workflow
// (#293) : elle prend la place du cas du candidat de référence, comptée sur
// main (`reference-counted`), de diagnostic ailleurs (`reference`). Entrée
// vide : le cas inchangé.
export type MeasuredCase = { name: MeasureCaseName; expected: MeasureCase } | { name: "run" | "run-counted"; candidate: string; counted: boolean };

export function measuredCase(name: MeasureCaseName, input: CandidateInput): MeasuredCase {
  if (input.kind === "reference") return { name, expected: MEASURE_CASES[name] };
  if (name === "reference-counted") return { name: "run-counted", candidate: input.candidate, counted: true };
  if (name === "reference") return { name: "run", candidate: input.candidate, counted: false };
  throw new Error(`A candidate replaces only the reference or reference-counted case, not ${name}`);
}

// Catégories d'une mesure valide (runner/verdict.ts) : un résultat du
// candidat. Toute autre est refusée.
const VALID_CATEGORIES = ["completed", "contract-failure", "candidate-failure", "stack-down-while-candidate"] as const satisfies readonly Exclude<Category, "invalid">[];

// Contrôle de la mesure d'un run : aucun verdict attendu, toute catégorie est
// un résultat, sauf `invalid`, une panne du banc (code 3) qui ne donne aucun
// résultat. La mesure est bien formée (un verdict et sa raison, ses sept
// phases ; terminée, l'oracle exécuté et son oracle.json gardé), son sel
// tiré, et elle compte quand elle doit compter, en citant son exécution de CI
// comme le contrôle de provenance l'exige (scripts/counted-provenance.ts).
export function runProblems({ counted, candidate }: { counted: boolean; candidate: string }, { exitCode, record, oracle }: Observed): string[] {
  const measure = record as MeasureView;
  const problems: string[] = [];
  if (exitCode !== 0) problems.push(`exit code is ${exitCode}, expected 0`);
  if (measure.candidate?.path !== candidate) problems.push(`candidate.path is ${String(measure.candidate?.path)}, expected ${candidate}`);
  const { category, reason } = measure.verdict ?? {};
  if (typeof category !== "string" || typeof reason !== "string") problems.push("verdict is missing");
  else if (category === "invalid") problems.push(`verdict is invalid (${reason}): the bench failed, the measure is not a result`);
  else if (!(VALID_CATEGORIES as readonly string[]).includes(category)) problems.push(`verdict is ${category} (${reason}): not a category of a valid measure`);
  else if (reason === "") problems.push("verdict.reason is empty");
  const names = (measure.phases ?? []).map(({ name }) => name);
  for (const phase of PHASES) if (!names.includes(phase)) problems.push(`phase ${phase} is missing`);
  const executed = measure.oracle?.executed;
  if (category === "completed" && executed !== true) problems.push(`verdict is completed, where oracle.executed is ${String(executed)}`);
  if (oracle === undefined) {
    if (executed === true) problems.push("oracle.json is missing, where oracle.executed is true");
    else if (category === "completed") problems.push("oracle.json is missing, where the verdict is completed");
  }
  problems.push(...saltProblems(measure, oracle));
  if (counted) problems.push(...countedProblems(measure), ...ciRunProblems(measure));
  return problems;
}
