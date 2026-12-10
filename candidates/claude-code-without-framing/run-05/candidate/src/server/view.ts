import type { DossierView, StatusName } from '../shared/types.js';
import type { LegacyDossier } from './legacy.js';

/** Libellé et verrous par statut : reprise de l'énumération `Status`. */
const STATUS: Record<StatusName, { label: string; applicantLocked: boolean; subjectLocked: boolean }> = {
  BROUILLON: { label: 'Brouillon', applicantLocked: false, subjectLocked: false },
  EN_INSTRUCTION: { label: 'En instruction', applicantLocked: true, subjectLocked: false },
  REMIS: { label: 'Remis', applicantLocked: true, subjectLocked: true },
};

/** aaaa-mm-jj → jj/mm/aaaa. */
export function screenDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

export function statusLabel(status: StatusName): string {
  return STATUS[status].label;
}

export function toView(d: LegacyDossier): DossierView {
  const s = STATUS[d.status];
  return {
    number: d.number,
    applicant: d.applicant,
    subject: d.subject,
    status: d.status,
    statusLabel: s.label,
    filedOn: screenDate(d.filedOn),
    submittedOn: d.submittedOn ? screenDate(d.submittedOn) : null,
    applicantLocked: s.applicantLocked,
    subjectLocked: s.subjectLocked,
    editable: !s.applicantLocked || !s.subjectLocked,
    submissionLinked: d.status === 'EN_INSTRUCTION' || d.status === 'REMIS',
  };
}
