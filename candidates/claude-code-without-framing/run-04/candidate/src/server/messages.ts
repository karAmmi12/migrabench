/**
 * Messages de saisie : texte exact de ApplicationResources.properties du
 * legacy (décodé de ses séquences \uXXXX).
 */
export const MESSAGES = {
  searchNumberMask: 'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
  searchFiledFromDate: 'La date « Déposé du » doit être au format jj/mm/aaaa.',
  searchFiledToDate: 'La date « Déposé au » doit être au format jj/mm/aaaa.',
  searchFiledToOrder:
    'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
  applicantRequired: 'Le demandeur est obligatoire.',
  applicantMaxLength: 'Le demandeur doit faire 80 caractères au plus.',
  subjectRequired: "L'objet est obligatoire.",
  subjectMaxLength: "L'objet doit faire 200 caractères au plus.",
} as const;

export const APPLICANT_MAX_LENGTH = 80;
export const SUBJECT_MAX_LENGTH = 200;
