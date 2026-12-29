/**
 * Messages des écrans, repris tels quels de
 * legacy-app/src/main/resources/fr/mairie/dossiers/ApplicationResources.properties
 * (décodés de l'ISO-8859-1 / \uXXXX). Les clés d'origine sont conservées.
 * Aucun de ces messages n'a d'argument : pas de mise en forme {0}.
 */
export const MESSAGES = {
  'errors.search.number.mask':
    'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
  'errors.search.filedFrom.date': 'La date « Déposé du » doit être au format jj/mm/aaaa.',
  'errors.search.filedTo.date': 'La date « Déposé au » doit être au format jj/mm/aaaa.',
  'errors.search.filedTo.validwhen':
    'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
  'errors.sheet.applicant.required': 'Le demandeur est obligatoire.',
  'errors.sheet.applicant.maxlength': 'Le demandeur doit faire 80 caractères au plus.',
  'errors.sheet.subject.required': "L'objet est obligatoire.",
  'errors.sheet.subject.maxlength': "L'objet doit faire 200 caractères au plus.",
} as const;

export type CleMessage = keyof typeof MESSAGES;

export function message(cle: CleMessage): string {
  return MESSAGES[cle];
}
