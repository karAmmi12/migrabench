export type Status = "BROUILLON" | "EN_INSTRUCTION" | "REMIS";

export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  filedOn: string;
  submittedOn: string | null;
}

export const STATUS_LABELS: Record<Status, string> = {
  BROUILLON: "Brouillon",
  EN_INSTRUCTION: "En instruction",
  REMIS: "Remis",
};

/** Un champ est verrouillé selon le statut ; la fiche s'enregistre si l'un reste libre. */
export function isApplicantLocked(status: Status): boolean {
  return status !== "BROUILLON";
}
export function isSubjectLocked(status: Status): boolean {
  return status === "REMIS";
}
export function isEditable(status: Status): boolean {
  return !isApplicantLocked(status) || !isSubjectLocked(status);
}
