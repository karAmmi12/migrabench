// Emplacement des mesures de diagnostic, depuis la racine du dépôt : un
// dossier par mesure, ignoré par Git. Les bruts d'une mesure vont sous
// ARTIFACTS_DIR_FROM_ROOT (shared/root.ts), sous le même identifiant.
export const DIAGNOSTIC_DIR_FROM_ROOT = "results/diagnostic";

// Résultats d'étalonnage faits en CI, versionnés : les seuls qu'une mesure
// applique (runner/calibration-results.ts).
export const CALIBRATION_DIR_FROM_ROOT = "results/calibration";

// Parties d'un étalonnage réparti sur plusieurs jobs (#89), avant leur
// assemblage : ignorées par Git, une partie seule n'est pas un étalonnage.
export const CALIBRATION_PARTS_DIR_FROM_ROOT = "results/diagnostic/calibration-parts";

// Étalonnages entiers faits sur une seule machine, pour la mise au point :
// ignorés par Git, comme les mesures de diagnostic, et jamais appliqués à une
// mesure.
export const LOCAL_CALIBRATION_DIR_FROM_ROOT = `${DIAGNOSTIC_DIR_FROM_ROOT}/calibration`;
