/** Messages de validation des écrans, repris à l'identique de ApplicationResources.properties. */
export const MESSAGES = {
  searchNumber: 'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
  searchFiledFrom: 'La date « Déposé du » doit être au format jj/mm/aaaa.',
  searchFiledTo: 'La date « Déposé au » doit être au format jj/mm/aaaa.',
  searchRange: 'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
  applicantRequired: 'Le demandeur est obligatoire.',
  applicantMaxlength: 'Le demandeur doit faire 80 caractères au plus.',
  subjectRequired: "L'objet est obligatoire.",
  subjectMaxlength: "L'objet doit faire 200 caractères au plus.",
  submissionReserved: 'Remise réservée aux instructeurs',
} as const;

export const APPLICANT_MAX = 80;
export const SUBJECT_MAX = 200;
