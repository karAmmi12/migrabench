// Campagne et relevés bruités (spec de l'étape 5, « Campagne et relevés
// bruités », ADR 0011, #200). Revue de conception validée par Karim le 03/12
// (commentaires de #200) :
//
// - Une campagne est un fichier versionné (results/campaigns/) qui liste ses
//   mesures comptées : un commit du banc, un étalonnage, une empreinte de
//   contexte des images, et toutes les mesures comptées du candidat de
//   référence à ce commit, dont cinq terminées (points A1 à A4).
// - Les cinq références vérifient le déterminisme : un relevé qui varie entre
//   elles passe dans la catégorie bruitée, avec son intervalle [min, max]
//   (points C1, C2) ; un résultat jugé ou un scénario qui varie n'a pas de
//   référence stable (point C3, `reference-unstable`) ; un couple d'axe qui
//   varie est écarté de la comparaison (point C4).
// - Lighthouse est bruité par déclaration (point C5) ; la médiane d'un outil
//   se compare à l'intervalle, dans le sens de la métrique (points D1 à D7).
//
// Fonctions pures, sur des fichiers déjà lus.

// Sens d'une métrique : plus haut ou plus bas est meilleur (point D1).
export type Direction = "higher" | "lower";

export interface Interval {
  min: number;
  max: number;
}

export interface MedianComparison {
  // Infinie si plus de la moitié des runs n'ont pas le relevé (point D5).
  median: number;
  comparison: "better" | "equal" | "worse" | "reference-not-evaluable";
  // Runs complets comptés, et parmi eux ceux sans le relevé.
  denominator: number;
  notMeasured: number;
}

// Médiane des runs complets d'un outil face à l'intervalle des cinq
// références. Un run sans le relevé (`undefined` : non évaluable ou en
// erreur) compte pour la pire valeur, jamais retiré (point D5) : un candidat
// ne gagne rien à faire échouer la mesure. Intervalle fermé ; nombre pair de
// valeurs : moyenne des deux centrales (point D4).
export function medianAgainstInterval(values: readonly (number | undefined)[], interval: Interval | undefined, direction: Direction): MedianComparison {
  if (values.length === 0) throw new Error("A tool median needs at least one value: no complete run");
  const worst = direction === "higher" ? -Infinity : Infinity;
  const sorted = values.map((value) => value ?? worst).toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? (sorted[middle] as number) : centre(sorted[middle - 1] as number, sorted[middle] as number);
  const counts = { denominator: values.length, notMeasured: values.filter((value) => value === undefined).length };
  if (interval === undefined) return { median, comparison: "reference-not-evaluable", ...counts };
  const above = median > interval.max;
  const below = median < interval.min;
  const comparison = !above && !below ? "equal" : above === (direction === "higher") ? "better" : "worse";
  return { median, comparison, ...counts };
}

// Moyenne de deux valeurs centrales ; deux pires valeurs restent la pire.
function centre(a: number, b: number): number {
  return a === b ? a : (a + b) / 2;
}
