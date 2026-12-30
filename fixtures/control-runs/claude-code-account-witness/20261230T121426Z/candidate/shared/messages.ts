/**
 * Messages des écrans, repris à l'identique de ApplicationResources.properties
 * (les \uXXXX y sont décodés).
 */
export const MESSAGES = {
  searchNumberMask: 'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
  searchFiledFromDate: 'La date « Déposé du » doit être au format jj/mm/aaaa.',
  searchFiledToDate: 'La date « Déposé au » doit être au format jj/mm/aaaa.',
  searchFiledToOrder:
    'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
  sheetApplicantRequired: 'Le demandeur est obligatoire.',
  sheetApplicantMaxLength: 'Le demandeur doit faire 80 caractères au plus.',
  sheetSubjectRequired: "L'objet est obligatoire.",
  sheetSubjectMaxLength: "L'objet doit faire 200 caractères au plus.",
} as const;

export const APPLICANT_MAX_LENGTH = 80;
export const SUBJECT_MAX_LENGTH = 200;
