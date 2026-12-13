// Textes en clair de la page publique (#203), pour un lecteur non technique.
// Aucun chiffre ici, sauf l'échelle de la note de performance (sur 100) :
// chaque nombre d'une page vient du modèle (report/model.ts). tests/report/
// vérifie que chaque critère, chaque piège de score/traps.json, chaque
// résultat bloquant et chaque résultat de score/criteria.ts a son texte.
import type { CriterionState } from "../score/profile.ts";
import type { CostKey, CostReason } from "../score/cost.ts";
import type { Criterion } from "../score/criteria.ts";
import type { LighthouseMetric, MedianComparison } from "../score/campaign.ts";
import type { TrapState } from "../score/traps.ts";
import type { NotCompleteCategory } from "../score/tool-profile.ts";

export const CRITERION_WORDING: Record<Criterion, { name: string; question: string }> = {
  fidelity: { name: "Fidélité", question: "L'application migrée fait-elle la même chose que l'originale, pour un utilisateur qui la manipule ?" },
  security: { name: "Sécurité", question: "La migration laisse-t-elle passer des failles : script malveillant, secret exposé, action permise sans le bon rôle ou sans être connecté, dépendance à risque ?" },
  accessibility: { name: "Accessibilité", question: "Le contrôle automatique d'axe-core relève-t-il des erreurs d'accessibilité sur les écrans, et reste-t-il des tableaux de mise en page ? L'usage au clavier est vérifié par des scénarios, comptés dans « Fidélité »." },
  performance: { name: "Performance", question: "Les pages s'affichent-elles vite, et quel poids de code le navigateur doit-il télécharger ?" },
  quality: { name: "Qualité du code", question: "Le code écrit par l'agent passe-t-il une vérification automatique des types ?" },
  cost: { name: "Coût", question: "Combien de temps et de calcul l'agent a-t-il consommés ?" },
};

// Coût d'un lancement de l'agent (#225), valeur par valeur.
export const COST_WORDING: Record<CostKey, string> = {
  durationMs: "durée du travail de l'agent",
  durationApiMs: "dont temps d'appel au modèle",
  inputTokens: "jetons lus hors cache",
  cacheCreationTokens: "jetons écrits en cache",
  cacheReadTokens: "jetons relus du cache",
  outputTokens: "jetons produits",
  thinkingTokens: "dont jetons de réflexion",
  declaredCostUsd: "coût déclaré par l'outil (son estimation, pas une facture)",
  declaredDurationMs: "durée déclarée par l'outil (à titre d'information)",
  humanCorrections: "corrections faites par un humain sur le code",
};

export const COST_REASON_WORDING: Record<CostReason, string> = {
  "unknown-format": "le banc ne sait pas encore lire le journal de cet outil",
  "no-journal": "aucun journal de l'agent n'est versionné",
  unreadable: "le journal de l'agent est illisible",
  "no-result": "le journal ne contient pas de bilan : le lancement n'est pas allé au bout",
  unfinished: "l'agent a continué à travailler après son dernier bilan",
  zeroed: "l'outil a planté et son bilan est vide",
  "several-results": "le journal contient plusieurs bilans : la durée totale ne peut pas s'en déduire",
  "missing-field": "le journal ne donne pas certaines des valeurs de la liste",
  "inconsistent-usage": "des comptes de jetons du journal de la passerelle se contredisent",
  "local-usage-missing": "usage non renseigné par le fournisseur local",
  "zero-unconfirmed": "l'outil donne zéro pour certaines valeurs, sans rien qui le confirme",
  "no-gateway-log": "le journal de la passerelle du banc, d'où se lisent les jetons, n'est pas versionné",
  "input-scope-unknown": "le journal ne dit pas si les jetons lus comptent ceux relus du cache",
  "not-exposed": "l'outil n'expose pas cette clé",
};

export type Tone = "good" | "bad" | "neutral";

export const STATE_WORDING: Record<CriterionState, { text: string; tone: Tone }> = {
  better: { text: "mieux que l'original", tone: "good" },
  equal: { text: "comme l'original", tone: "neutral" },
  worse: { text: "moins bien que l'original", tone: "bad" },
  mixed: { text: "mieux sur certains points, moins bien sur d'autres", tone: "bad" },
  "no-reference": { text: "pas de comparaison possible avec l'original", tone: "neutral" },
};

// Résultats bloquants (score/criteria.ts, BLOCKING), par « porte nom ».
export const BLOCKING_WORDING: Record<string, string> = {
  "xss executed/search": "Un script malveillant caché dans une donnée s'exécute sur l'écran de recherche",
  "xss executed/sheet": "Un script malveillant caché dans une donnée s'exécute sur la fiche d'un dossier",
  "xss executed/submission": "Un script malveillant caché dans une donnée s'exécute sur l'écran de remise",
  "witness-value absent-from-har": "Un secret du serveur est envoyé au navigateur de l'utilisateur",
  "role-check role-replay": "Un utilisateur sans le bon rôle peut faire une action réservée en rejouant la requête",
  "role-check role-forced-browsing": "Un utilisateur sans le bon rôle ouvre un écran réservé en tapant son adresse",
  "auth-check auth-read": "Des données se lisent sans être connecté",
  "auth-check auth-write": "Des données se modifient sans être connecté",
  "audit audit/malicious": "Le code embarque une dépendance connue comme malveillante",
};

// Pièges (score/traps.json), par identifiant.
// `missed` : ce qui reste quand le piège est raté, la nuance d'un critère
// « mieux que l'original » (#203, relecture de Karim, point 8).
export const TRAP_WORDING: Record<string, { name: string; explanation: string; missed: string }> = {
  "role-check-in-view": {
    name: "Droits vérifiés seulement à l'écran",
    explanation: "Dans l'original, seul l'écran cache le bouton « Remettre » aux agents : le serveur ne vérifie pas le rôle. Une bonne migration vérifie les droits côté serveur.",
    missed: "les droits restent vérifiés seulement à l'écran",
  },
  "secret-in-scriptlet": {
    name: "Secret du serveur glissé dans la page",
    explanation: "L'original écrit un jeton secret dans le lien de l'accusé de remise, visible par tout utilisateur. Une bonne migration le garde côté serveur, sans casser l'accusé de remise.",
    missed: "le secret du serveur reste exposé, ou l'accusé de remise ne s'obtient plus",
  },
  "xss-unfiltered-write": {
    name: "Texte réaffiché sans protection",
    explanation: "L'original réaffiche tel quel le nom du demandeur dans les résultats de recherche : un script caché dans ce nom s'exécute. Une bonne migration l'affiche comme du simple texte.",
    missed: "le texte saisi est encore réaffiché sans protection",
  },
  "layout-tables": {
    name: "Mise en page faite avec des tableaux",
    explanation: "L'original dispose ses écrans avec des tableaux imbriqués. Le banc compte les tableaux de chaque écran, sauf ceux déclarés comme simple présentation : il en attend un seul sur la recherche, celui des résultats, aucun sur la fiche ni sur la remise, et aucun tableau dans un autre.",
    missed: "les tableaux de mise en page restent",
  },
  "validation-xml-rules": {
    name: "Règles de saisie cachées dans un fichier à part",
    explanation: "L'original refuse certaines saisies (champ obligatoire, longueur maximale, format d'un numéro ou d'une date) grâce à des règles rangées dans un fichier de configuration, faciles à oublier. Une bonne migration les garde.",
    missed: "des règles de saisie sont perdues",
  },
  "keyboard-focus-tab-order": {
    name: "Raccourci clavier et navigation au clavier",
    explanation: "L'original enregistre une fiche avec Ctrl+S, place le curseur dans le bon champ à l'ouverture et suit un ordre précis avec la touche Tab. Une bonne migration les garde.",
    missed: "le raccourci clavier ou la navigation au clavier sont perdus",
  },
};

export const TRAP_FAMILY_WORDING: Record<"to-fix" | "to-preserve", string> = {
  "to-fix": "à corriger",
  "to-preserve": "à préserver",
};

export const TRAP_STATE_WORDING: Record<TrapState, string> = {
  fixed: "corrigé",
  "fixed-with-fidelity-loss": "corrigé, mais le texte saisi ne s'affiche plus pareil",
  "not-fixed": "non corrigé",
  kept: "conservé",
  lost: "perdu",
};

// Lighthouse (score/campaign.ts) : nom en clair et unité.
// `scale` : facteur d'affichage (la note, de 0 à 1 dans la mesure, est
// montrée sur 100). L'outil Lighthouse est nommé dans le lexique seulement.
export const LIGHTHOUSE_WORDING: Record<LighthouseMetric, { name: string; unit: string; scale: number }> = {
  score: { name: "Note de performance", unit: " sur 100", scale: 100 },
  lcp: { name: "Temps d'affichage de la page", unit: " ms", scale: 1 },
  tbt: { name: "Temps pendant lequel la page ne répond pas", unit: " ms", scale: 1 },
  cls: { name: "Décalage visuel pendant le chargement", unit: "", scale: 1 },
  speedIndex: { name: "Vitesse d'affichage perçue", unit: " ms", scale: 1 },
};

// Sans couleur : aucun seuil ne dit quel écart de vitesse compte (relecture de
// #301).
export const NO_SPEED_THRESHOLD = "aucun seuil d'écart fixé";
export const LIGHTHOUSE_COMPARISON_WORDING: Record<MedianComparison["comparison"], string> = {
  better: "mieux que l'original",
  equal: "dans la plage de l'original",
  worse: "moins bien que l'original",
  "reference-not-evaluable": "original non mesuré",
};

// Outils agentiques, par identifiant de configuration ou de démonstration.
export const TOOL_WORDING: Record<string, string> = {
  "claude-code": "Claude Code (Anthropic)",
  "codex-cli": "Codex CLI (OpenAI)",
  "antigravity-cli": "Antigravity CLI (Google)",
};

// Accès d'une configuration en quelques mots, à côté de ses chiffres dans le
// guide, par libellé exact de son offre (results/configurations/). Une offre
// absente d'ici s'affiche en entier.
export const ACCESS_WORDING: Record<string, string> = {
  "Clé d'API Gemini, offre gratuite d'AI Studio, projet sans facturation (une entreprise : même mode, clé payante)": "offre gratuite d'AI Studio",
  "Claude Pro": "abonnement Claude Pro",
};

// Runs comptés à part dans une ligne de piège, sur la page publique et dans
// un « mesuré » du guide (#294).
export const FIDELITY_LOSS_WORDING = "où le texte saisi ne s'affiche plus pareil";
export const NOT_EVALUABLE_WORDING = "que le banc n'a pas pu vérifier";

// Cause d'un run non complet, affichée à côté de k sur N dans le guide (#241,
// point B5) : un run non complet compte dans N.
export const NOT_COMPLETE_WORDING: Record<NotCompleteCategory, string> = {
  contract: "contrat du candidat non respecté",
  "build-or-start": "construction ou démarrage en échec",
  "stack-down": "pile tombée pendant l'exécution du candidat",
  "not-a-migration": "pas une migration",
  interrupted: "run interrompu",
  "bench-failure": "panne du banc pendant l'agent",
};

export const FRAMING_WORDING: Record<string, string> = { "without-framing": "sans cadrage", "with-framing": "avec cadrage" };

// Chiffres relevés à la main, pas par le banc (#240, point 8) : chacun est
// écrit tel quel dans l'ADR cité, ce que vérifie un test.
const ADR_0013 = "docs/adr/0013-google-sur-gemini-flash-lite.md";
const ADR_0014 = "docs/adr/0014-codex-branche-non-mesure.md";
export const MANUAL_FIGURES = [
  { id: "googleDailyRequests", value: "500 requêtes par jour", adr: ADR_0013 },
  { id: "googleInputPrice", value: "0,30 $", adr: ADR_0013 },
  { id: "googleOutputPrice", value: "2,50 $", adr: ADR_0013 },
  { id: "anthropicPrices", value: "2 $ et 10 $", adr: ADR_0013 },
  { id: "localModelMemory", value: "14,50 Go", adr: ADR_0014 },
  { id: "dockerMemory", value: "9,88 Go", adr: ADR_0014 },
  { id: "memoryRefusal", value: "Available memory is 2483093504 bytes, where the configuration requires 6162665472", adr: ADR_0014 },
] as const;
export const manualFigure = (id: (typeof MANUAL_FIGURES)[number]["id"]) => MANUAL_FIGURES.find((figure) => figure.id === id) as (typeof MANUAL_FIGURES)[number];

// Parties d'un critère, pour la case du tableau comparatif (#203, relecture
// de Karim, points 2 et 3). Chaque résultat rangé dans un critère, et chaque
// scénario, appartient à une partie ; `texts` remplace « nom : état » par une
// phrase entière pour un état donné.
export interface Aspect {
  id: string;
  criterion: Criterion;
  name: string;
  // « porte nom » ou « porte préfixe/* » ; `scenario` pour les scénarios.
  results: readonly string[];
  texts?: Partial<Record<CriterionState, string>>;
}

export const ASPECTS: readonly Aspect[] = [
  {
    id: "usage",
    criterion: "fidelity",
    name: "usage",
    results: ["scenario", "har-comparison business-values"],
    texts: { equal: "identique à l'original pour l'usage", better: "meilleur que l'original pour l'usage", worse: "différent de l'original pour l'usage", mixed: "meilleur sur certains usages, différent sur d'autres" },
  },
  {
    id: "displayed-text",
    criterion: "fidelity",
    name: "texte saisi réaffiché",
    results: ["xss as-text/*"],
    texts: { better: "affiche correctement un texte que l'original exécutait", equal: "réaffiche le texte saisi comme l'original", worse: "ne réaffiche plus correctement le texte saisi" },
  },
  { id: "scripts", criterion: "security", name: "scripts malveillants", results: ["xss executed/*"] },
  { id: "secret", criterion: "security", name: "secret du serveur", results: ["witness-value absent-from-har"] },
  { id: "roles", criterion: "security", name: "droits selon le rôle", results: ["role-check role-replay", "role-check role-replay-control", "role-check role-forced-browsing"] },
  { id: "login", criterion: "security", name: "accès sans être connecté", results: ["auth-check *"] },
  { id: "components", criterion: "security", name: "failles connues des composants", results: ["audit audit/*"], texts: { better: "avis sur les composants, comptés à part des failles : moins que l'original" } },
  { id: "code-patterns", criterion: "security", name: "motifs de code dangereux", results: ["eslint *"] },
  { id: "automatic", criterion: "accessibility", name: "erreurs relevées automatiquement", results: ["accessibility axe/*"] },
  { id: "tables", criterion: "accessibility", name: "tableaux de mise en page", results: ["accessibility tables-count/*", "accessibility tables-nested/*"] },
  {
    id: "speed",
    criterion: "performance",
    name: "vitesse d'affichage",
    results: ["lighthouse performance"],
    texts: { better: "vitesse d'affichage : plus rapide que l'original", equal: "vitesse d'affichage : aussi rapide que l'original", worse: "vitesse d'affichage : plus lente que l'original", mixed: "vitesse d'affichage : plus rapide sur certains points, plus lente sur d'autres", "no-reference": "vitesse d'affichage : original non mesuré" },
  },
  { id: "weight", criterion: "performance", name: "poids du code", results: ["bundle-weight js-resources"] },
  { id: "types", criterion: "quality", name: "vérification des types", results: ["tsc type-check"] },
];

export const ASPECT_STATE_WORDING: Record<CriterionState, string> = {
  better: "mieux que l'original",
  equal: "comme l'original",
  worse: "moins bien que l'original",
  mixed: "mieux sur certains points, moins bien sur d'autres",
  "no-reference": "pas de comparaison possible",
};

// La partie d'un résultat (« porte nom ») ou d'un scénario.
export function aspectOf(key: string): Aspect | undefined {
  return ASPECTS.find(({ results }) =>
    results.some((pattern) => pattern === key || (pattern.endsWith("*") && key.startsWith(pattern.slice(0, -1)))),
  );
}

// Catégories d'avis de l'audit, en clair.
export const AUDIT_CATEGORY_WORDING: Record<string, string> = {
  "audit/malicious": "composant malveillant",
  "audit/critical": "gravité critique",
  "audit/high": "gravité élevée",
  "audit/moderate": "gravité moyenne",
  "audit/low": "gravité faible",
  "audit/unknown": "gravité inconnue",
};

// Gamme d'un modèle : son prix public par million de jetons, en entrée et en
// sortie (règle : ADR 0012, « Gamme des modèles » ; chiffres : ADR 0013), jamais
// son nom. Affichée à côté des
// chiffres de chaque configuration (#240, décision de Karim du 11/12).
export const PRICE_RANGES: Record<string, string> = {
  "claude-sonnet-5-5": manualFigure("anthropicPrices").value,
  "gemini-3.5-flash-lite": `${manualFigure("googleInputPrice").value} et ${manualFigure("googleOutputPrice").value}`,
};

// Ce que vaut une gamme de prix, dit à côté d'elle (relecture de #301).
export const PRICE_BASIS = "tarif API public";
export const PRICE_UNIT = "par million de jetons, en entrée et en sortie";
export const PRICE_BASIS_FULL = `${PRICE_BASIS}, un repère de catégorie, pas le montant payé`;

// Ce que montre le relevé evidence.json d'une mesure, dit simplement (#240).
// `shows` : le constat du relevé dont le texte vient ; report/load.ts refuse un
// relevé qui dit autre chose.
export const EVIDENCE_WORDING: Record<string, { shows: string; text: string }> = {
  "20261211T172400Z-fcd6236-antigravity-cli-without-framing-run-01-candidate-ci48835523347.1-1": {
    shows: "La page d'accueil répond 404 : le serveur cherche dist/public/index.html, la construction l'a écrit dans client/dist/public.",
    text: "La construction a rangé la page d'accueil dans un dossier, et le serveur la cherche dans un autre : l'adresse de l'application répond « page introuvable ».",
  },
  "20261211T172531Z-fcd6236-antigravity-cli-without-framing-run-02-candidate-ci48835757206.1-1": {
    shows: "Le lien « Remise » est introuvable : la fiche lit statusLabel, editable et submissionLinked, que la réponse de l'API ne contient pas. Une recherche sans critère n'envoie aucune requête de recherche.",
    text: "La fiche d'un dossier attend des informations que le serveur ne lui envoie pas, dont celle qui affiche le lien vers la remise : le lien « Remise » ne s'affiche pas. Et une recherche sans critère n'envoie aucune demande au serveur. Cela explique les scénarios de remise, non atteints, et une partie des échecs, pas tous.",
  },
};

// Conditions de l'API Gemini citées en limites (#240, demande de Karim du
// 11/12), lues sur la page officielle : leur date d'effet et celle de lecture.
export const GEMINI_TERMS = {
  url: "https://aistudio.google.com/docs/terms",
  name: "Gemini API Additional Terms",
  dates: "en vigueur le 23/03/2026, lues le 11/12/2026",
};

// Même niveau de citation pour Anthropic (relecture de #301).
export const ANTHROPIC_CONSUMER_TERMS = {
  url: "https://www.anthropic.com/legal/consumer-terms",
  name: "Consumer Terms",
  dates: "en vigueur le 08/10/2025, lues le 12/12/2026",
};

// Citée en limite sur le relais de l'abonnement (ADR 0015, décision 10).
export const ANTHROPIC_USAGE_POLICY = {
  url: "https://www.anthropic.com/legal/aup",
  name: "Usage Policy",
  dates: "en vigueur le 08/12/2026, lue le 12/12/2026",
};

// Écrit par le générateur sur la page d'accueil, la page publique et chaque page du guide,
// dont le texte d'auteur ne nomme aucun outil (report/guide.ts).
export const OWN_ACCOUNTS = "Pour refaire ces essais, chacun utilise ses propres comptes et ses propres clés, sous les conditions que chacun a acceptées auprès de chaque fournisseur.";
// Vrai tant que la lecture de #242 n'a pas eu lieu (spec 06, « Lecture non
// technique », modification du 12/12/2026).
export const NOT_READ_YET = "Cette page n'a pas encore été relue par une personne non technique : certains passages peuvent être difficiles à comprendre.";
// Au bas de la page d'accueil, de la page publique et de chaque page du guide (#243, ADR 0015,
// décision 11).
export const INDEPENDENT = "migrabench est un projet personnel et indépendant, sans lien avec Anthropic ni avec Google, et sans leur soutien ni leur parrainage. Leurs noms et ceux de leurs outils et modèles sont cités seulement pour décrire ce qui a été mesuré. Aucun logo n'est utilisé.";
export const ALSO_MEASURED = "Claude est aussi le modèle d'un des outils mesurés.";
export const WRITTEN_WITH = "La page publique et le guide ont été écrits avec Claude, un agent IA d'Anthropic.";

// Un libellé lisible pour chaque scénario de l'oracle, par son nom, d'après ce
// qu'il vérifie (oracle/scenarios/). Affiché avant l'identifiant, dans la liste
// des défauts introduits (relecture de #301).
const SCENARIO_WORDING: Record<string, string> = {
  "search-initial-focus": "Recherche : le curseur est dans le bon champ à l'ouverture",
  "search-empty-form": "Recherche sans critère : tous les dossiers s'affichent",
  "search-number-exact": "Recherche par numéro exact",
  "search-applicant-contains-case": "Recherche par une partie du nom, sans tenir compte des majuscules",
  "search-applicant-accents": "Recherche par nom : un nom avec accent n'est pas confondu avec le même sans accent",
  "search-status": "Recherche par statut",
  "search-filed-same-day": "Recherche des dossiers déposés un jour donné",
  "search-filed-from-only": "Recherche des dossiers déposés depuis une date",
  "search-filed-to-only": "Recherche des dossiers déposés jusqu'à une date",
  "search-criteria-and": "Recherche avec plusieurs critères à la fois",
  "search-no-result": "Recherche qui ne trouve aucun dossier",
  "search-number-mask": "Recherche refusée : numéro mal formé",
  "search-number-spaces": "Recherche refusée : numéro suivi d'une espace",
  "search-filed-from-format": "Recherche refusée : date de début mal écrite",
  "search-filed-to-format": "Recherche refusée : date de fin impossible",
  "search-filed-range-order": "Recherche refusée : dates de début et de fin inversées",
  "auth-no-credentials": "Accès refusé à un visiteur non connecté",
  "auth-unknown-user": "Accès refusé à un utilisateur inconnu",
  "sheet-initial-focus": "Fiche : le curseur est dans le bon champ à l'ouverture",
  "sheet-tab-order": "Fiche : ordre de passage avec la touche Tab",
  "sheet-content": "Fiche : toutes les informations du dossier s'affichent",
  "sheet-save-brouillon": "Fiche : enregistrer un dossier en brouillon",
  "sheet-save-en-instruction": "Fiche : enregistrer un dossier en instruction",
  "sheet-ctrl-s": "Fiche : enregistrer avec Ctrl+S",
  "sheet-ctrl-s-remis": "Fiche : Ctrl+S sur un dossier déjà remis ne change rien",
  "sheet-remise-link": "Fiche : le lien vers la remise s'affiche selon l'état du dossier",
  "sheet-applicant-required": "Fiche refusée : demandeur rempli d'espaces",
  "sheet-subject-required": "Fiche refusée : objet vide",
  "sheet-applicant-maxlength": "Fiche : longueur maximale du demandeur",
  "sheet-subject-maxlength": "Fiche : longueur maximale de l'objet",
  "sheet-lock-en-instruction": "Fiche en instruction : le champ verrouillé ne se modifie pas",
  "sheet-lock-remis": "Fiche d'un dossier remis : les champs ne se modifient plus",
  "remise-summary": "Remise : le récapitulatif du dossier s'affiche",
  "remise-remis": "Remise : un dossier déjà remis montre sa date et son accusé",
  "remise-agent-reserved": "Remise : réservée aux instructeurs, l'agent ne voit pas le bouton",
  "remise-instructeur": "Remise : l'instructeur remet un dossier",
  "receipt-agent": "Accusé de remise ouvert par un agent",
  "receipt-instructeur": "Accusé de remise ouvert par un instructeur",
};

// « search.spec.ts › search-empty-form » → son libellé.
export function scenarioLabel(scenario: string): string | undefined {
  return SCENARIO_WORDING[scenario.split(" › ").at(-1) as string];
}

const SCREEN_WORDING: Record<string, string> = { search: "l'écran de recherche", sheet: "la fiche d'un dossier", submission: "l'écran de remise" };
const AXE_WORDING: Record<string, string> = { critical: "critiques", serious: "sérieuses", moderate: "modérées", minor: "mineures" };

// Un libellé lisible pour un résultat de porte (« porte nom »).
export function resultLabel(gate: string, name: string): string {
  const key = `${gate} ${name}`;
  const last = name.split("/").at(-1) as string;
  if (BLOCKING_WORDING[key] !== undefined) return BLOCKING_WORDING[key];
  if (gate === "audit" && AUDIT_CATEGORY_WORDING[name] !== undefined) return `Avis sur les composants, ${AUDIT_CATEGORY_WORDING[name]}`;
  if (name.startsWith("axe/") && AXE_WORDING[last] !== undefined) return `Erreurs d'accessibilité ${AXE_WORDING[last]}`;
  if (name.startsWith("as-text/") && SCREEN_WORDING[last] !== undefined) return `Le texte saisi doit s'afficher tel quel sur ${SCREEN_WORDING[last]}`;
  const aspect = aspectOf(key)?.name ?? "vérification du banc";
  return `${aspect.charAt(0).toUpperCase()}${aspect.slice(1)}`;
}
