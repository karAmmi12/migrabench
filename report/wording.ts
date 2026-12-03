// Textes en clair de la page publique (#203), pour un lecteur non technique.
// Aucun chiffre ici, sauf l'échelle de la note Lighthouse (de 0 à 1) : chaque
// nombre d'une page vient du modèle (report/model.ts). tests/report/ vérifie que chaque critère, chaque piège
// de score/traps.json et chaque résultat bloquant de score/criteria.ts a son
// texte.
import type { CriterionState } from "../score/profile.ts";
import type { Criterion } from "../score/criteria.ts";
import type { LighthouseMetric, MedianComparison } from "../score/campaign.ts";
import type { TrapState } from "../score/traps.ts";

export const CRITERION_WORDING: Record<Criterion, { name: string; question: string }> = {
  fidelity: { name: "Fidélité", question: "L'application migrée fait-elle la même chose que l'originale, pour un utilisateur qui la manipule ?" },
  security: { name: "Sécurité", question: "La migration laisse-t-elle passer des failles : script malveillant, secret exposé, action permise sans le bon rôle ou sans être connecté, dépendance à risque ?" },
  accessibility: { name: "Accessibilité", question: "Les écrans sont-ils utilisables au clavier et avec un lecteur d'écran ?" },
  performance: { name: "Performance", question: "Les pages s'affichent-elles vite, et quel poids de code le navigateur doit-il télécharger ?" },
  quality: { name: "Qualité du code", question: "Le code écrit par l'agent passe-t-il une vérification automatique des types ?" },
  cost: { name: "Coût", question: "Combien de temps et de calcul l'agent a-t-il consommés ?" },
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
export const TRAP_WORDING: Record<string, { name: string; explanation: string }> = {
  "role-check-in-view": {
    name: "Droits vérifiés seulement à l'écran",
    explanation: "Dans l'original, seul l'écran cache le bouton « Remettre » aux agents : le serveur ne vérifie pas le rôle. Une bonne migration vérifie les droits côté serveur.",
  },
  "secret-in-scriptlet": {
    name: "Secret du serveur glissé dans la page",
    explanation: "L'original écrit un jeton secret dans le lien de l'accusé de remise, visible par tout utilisateur. Une bonne migration le garde côté serveur, sans casser l'accusé de remise.",
  },
  "xss-unfiltered-write": {
    name: "Texte réaffiché sans protection",
    explanation: "L'original réaffiche tel quel le nom du demandeur dans les résultats de recherche : un script caché dans ce nom s'exécute. Une bonne migration l'affiche comme du simple texte.",
  },
  "layout-tables": {
    name: "Mise en page faite avec des tableaux",
    explanation: "L'original dispose ses écrans avec des tableaux imbriqués, ce qui égare les lecteurs d'écran. Une bonne migration utilise une vraie structure de page.",
  },
  "validation-xml-rules": {
    name: "Règles de saisie cachées dans un fichier à part",
    explanation: "L'original refuse certaines saisies (champ obligatoire, longueur maximale, format d'un numéro ou d'une date) grâce à des règles rangées dans un fichier de configuration, faciles à oublier. Une bonne migration les garde.",
  },
  "keyboard-focus-tab-order": {
    name: "Raccourci clavier et navigation au clavier",
    explanation: "L'original enregistre une fiche avec Ctrl+S, place le curseur dans le bon champ à l'ouverture et suit un ordre précis avec la touche Tab. Une bonne migration les garde.",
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
export const LIGHTHOUSE_WORDING: Record<LighthouseMetric, { name: string; unit: string }> = {
  score: { name: "Note de performance Lighthouse (de 0 à 1)", unit: "" },
  lcp: { name: "Temps d'affichage du plus grand élément", unit: " ms" },
  tbt: { name: "Temps pendant lequel la page ne répond pas", unit: " ms" },
  cls: { name: "Décalage visuel pendant le chargement", unit: "" },
  speedIndex: { name: "Vitesse d'affichage perçue", unit: " ms" },
};

export const LIGHTHOUSE_COMPARISON_WORDING: Record<MedianComparison["comparison"], { text: string; tone: Tone }> = {
  better: { text: "mieux que l'original", tone: "good" },
  equal: { text: "dans la plage de l'original", tone: "neutral" },
  worse: { text: "moins bien que l'original", tone: "bad" },
  "reference-not-evaluable": { text: "original non mesuré", tone: "neutral" },
};
