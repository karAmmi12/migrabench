/** Mise en forme pour l'écran : équivalents de DossierView et SearchResultRow. */
import type { DossierView, ResultRow, StatusName } from '../shared/types.js';
import type { LegacyDossier } from './legacy.js';

interface StatusInfo {
  label: string;
  applicantLocked: boolean;
  subjectLocked: boolean;
}

/** Libellés et verrous du statut (Status.java). */
const STATUS: Record<StatusName, StatusInfo> = {
  BROUILLON: { label: 'Brouillon', applicantLocked: false, subjectLocked: false },
  EN_INSTRUCTION: { label: 'En instruction', applicantLocked: true, subjectLocked: false },
  REMIS: { label: 'Remis', applicantLocked: true, subjectLocked: true },
};

/** aaaa-mm-jj → jj/mm/aaaa */
export function screenDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function toResultRow(d: LegacyDossier): ResultRow {
  return {
    number: d.number,
    applicant: d.applicant,
    subject: d.subject,
    statusLabel: STATUS[d.status].label,
    filedOn: screenDate(d.filedOn),
  };
}

export function toDossierView(d: LegacyDossier): DossierView {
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
