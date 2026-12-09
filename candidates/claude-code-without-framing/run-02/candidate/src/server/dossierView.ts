import { isoToScreen } from '../shared/screenDate.js';
import type { DossierView, SearchRow, StatusName } from '../shared/types.js';
import type { LegacyDossier } from './legacyClient.js';

interface StatusRules {
  label: string;
  applicantLocked: boolean;
  subjectLocked: boolean;
}

/** Statuts et verrous, comme Status.java. */
const STATUS: Record<StatusName, StatusRules> = {
  BROUILLON: { label: 'Brouillon', applicantLocked: false, subjectLocked: false },
  EN_INSTRUCTION: { label: 'En instruction', applicantLocked: true, subjectLocked: false },
  REMIS: { label: 'Remis', applicantLocked: true, subjectLocked: true },
};

export function toRow(dossier: LegacyDossier): SearchRow {
  return {
    number: dossier.number,
    applicant: dossier.applicant,
    subject: dossier.subject,
    statusLabel: STATUS[dossier.status].label,
    filedOn: isoToScreen(dossier.filedOn),
  };
}

export function toView(dossier: LegacyDossier, canSubmit: boolean): DossierView {
  const rules = STATUS[dossier.status];
  return {
    number: dossier.number,
    applicant: dossier.applicant,
    subject: dossier.subject,
    status: dossier.status,
    statusLabel: rules.label,
    filedOn: isoToScreen(dossier.filedOn),
    submittedOn: dossier.submittedOn === null ? null : isoToScreen(dossier.submittedOn),
    applicantLocked: rules.applicantLocked,
    subjectLocked: rules.subjectLocked,
    editable: !rules.applicantLocked || !rules.subjectLocked,
    submissionLinked: dossier.status === 'EN_INSTRUCTION' || dossier.status === 'REMIS',
    canSubmit,
  };
}
