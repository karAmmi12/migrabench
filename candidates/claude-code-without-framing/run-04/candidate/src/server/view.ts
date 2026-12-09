import { isoToScreen } from './dates.js';
import type { LegacyDossier } from './legacy.js';
import type { DossierView, SearchRow, StatusName } from './types.js';

/**
 * Libellé et verrous de chaque statut (enum `Status` du legacy). Les verrous
 * sont aussi appliqués par l'API (409) : ici ils servent à l'affichage.
 */
const STATUSES: Record<StatusName, { label: string; applicantLocked: boolean; subjectLocked: boolean }> = {
  BROUILLON: { label: 'Brouillon', applicantLocked: false, subjectLocked: false },
  EN_INSTRUCTION: { label: 'En instruction', applicantLocked: true, subjectLocked: false },
  REMIS: { label: 'Remis', applicantLocked: true, subjectLocked: true },
};

function statusOf(dossier: LegacyDossier) {
  const status = STATUSES[dossier.status];
  if (!status) throw new Error(`Statut inconnu : ${String(dossier.status)}`);
  return status;
}

export function toSearchRow(dossier: LegacyDossier): SearchRow {
  return {
    number: dossier.number,
    applicant: dossier.applicant,
    subject: dossier.subject,
    statusLabel: statusOf(dossier).label,
    filedOn: isoToScreen(dossier.filedOn),
  };
}

export function toView(dossier: LegacyDossier, role: string): DossierView {
  const status = statusOf(dossier);
  return {
    number: dossier.number,
    applicant: dossier.applicant,
    subject: dossier.subject,
    status: dossier.status,
    statusLabel: status.label,
    filedOn: isoToScreen(dossier.filedOn),
    submittedOn: dossier.submittedOn ? isoToScreen(dossier.submittedOn) : null,
    applicantLocked: status.applicantLocked,
    subjectLocked: status.subjectLocked,
    editable: !status.applicantLocked || !status.subjectLocked,
    submissionLinked: dossier.status === 'EN_INSTRUCTION' || dossier.status === 'REMIS',
    canSubmit: dossier.status === 'EN_INSTRUCTION' && canSubmit(role),
  };
}

/** La remise est réservée aux instructeurs. */
export function canSubmit(role: string): boolean {
  return role === 'instructeur';
}
