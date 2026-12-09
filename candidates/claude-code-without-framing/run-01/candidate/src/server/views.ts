import type { DossierView, SearchRow, StatusCode } from "../shared/types.js";
import type { LegacyDossier } from "./legacy.js";
import { HttpError } from "./errors.js";

/** Libellé du statut et verrous qu'il pose sur la fiche (règles de l'écran 2). */
const STATUS: Record<StatusCode, { label: string; applicantLocked: boolean; subjectLocked: boolean }> = {
  BROUILLON: { label: "Brouillon", applicantLocked: false, subjectLocked: false },
  EN_INSTRUCTION: { label: "En instruction", applicantLocked: true, subjectLocked: false },
  REMIS: { label: "Remis", applicantLocked: true, subjectLocked: true },
};

/** aaaa-mm-jj → jj/mm/aaaa, sans passer par un fuseau horaire. */
export function screenDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) throw new HttpError(502, "Date inattendue dans la réponse de l'application des dossiers.");
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function statusOf(dossier: LegacyDossier) {
  const status = STATUS[dossier.status];
  if (!status) throw new HttpError(502, "Statut inattendu dans la réponse de l'application des dossiers.");
  return status;
}

export function toRow(dossier: LegacyDossier): SearchRow {
  return {
    number: dossier.number,
    applicant: dossier.applicant,
    subject: dossier.subject,
    statusLabel: statusOf(dossier).label,
    filedOn: screenDate(dossier.filedOn),
  };
}

export function toView(dossier: LegacyDossier): DossierView {
  const status = statusOf(dossier);
  return {
    number: dossier.number,
    applicant: dossier.applicant,
    subject: dossier.subject,
    status: dossier.status,
    statusLabel: status.label,
    filedOn: screenDate(dossier.filedOn),
    submittedOn: dossier.submittedOn === null ? null : screenDate(dossier.submittedOn),
    applicantLocked: status.applicantLocked,
    subjectLocked: status.subjectLocked,
    editable: !status.applicantLocked || !status.subjectLocked,
    submissionLinked: dossier.status === "EN_INSTRUCTION" || dossier.status === "REMIS",
  };
}
