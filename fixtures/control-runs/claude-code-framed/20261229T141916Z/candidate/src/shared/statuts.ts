/**
 * Statuts d'un dossier et verrous qu'ils posent sur la fiche.
 * Source : Status.java (libellé, applicantLocked, subjectLocked, isEditable).
 */
export const STATUTS = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'] as const;
export type Statut = (typeof STATUTS)[number];

interface InfoStatut {
  libelle: string;
  demandeurVerrouille: boolean;
  objetVerrouille: boolean;
}

const INFOS: Record<Statut, InfoStatut> = {
  BROUILLON: { libelle: 'Brouillon', demandeurVerrouille: false, objetVerrouille: false },
  EN_INSTRUCTION: { libelle: 'En instruction', demandeurVerrouille: true, objetVerrouille: false },
  REMIS: { libelle: 'Remis', demandeurVerrouille: true, objetVerrouille: true },
};

export function estStatut(valeur: unknown): valeur is Statut {
  return typeof valeur === 'string' && (STATUTS as readonly string[]).includes(valeur);
}

export function libelleStatut(statut: Statut): string {
  return INFOS[statut].libelle;
}

export function demandeurVerrouille(statut: Statut): boolean {
  return INFOS[statut].demandeurVerrouille;
}

export function objetVerrouille(statut: Statut): boolean {
  return INFOS[statut].objetVerrouille;
}

/** Au moins un champ reste modifiable : « Enregistrer » et Ctrl+S sont actifs. */
export function modifiable(statut: Statut): boolean {
  return !demandeurVerrouille(statut) || !objetVerrouille(statut);
}

/** Lien « Remise » sur la fiche : EN_INSTRUCTION ou REMIS (DossierView.isSubmissionLinked). */
export function remiseLiee(statut: Statut): boolean {
  return statut === 'EN_INSTRUCTION' || statut === 'REMIS';
}
