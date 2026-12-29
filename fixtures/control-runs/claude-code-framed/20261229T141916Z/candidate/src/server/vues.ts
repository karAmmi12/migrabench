import type { DossierVue } from '../shared/contrat.js';
import { demandeurVerrouille, modifiable, objetVerrouille, remiseLiee } from '../shared/statuts.js';
import type { DossierApi } from './legacy.js';

/** DossierView.java : le dossier et les verrous que son statut pose sur la fiche. */
export function vueDossier(dossier: DossierApi): DossierVue {
  return {
    number: dossier.number,
    applicant: dossier.applicant,
    subject: dossier.subject,
    status: dossier.status,
    filedOn: dossier.filedOn,
    submittedOn: dossier.submittedOn,
    demandeurVerrouille: demandeurVerrouille(dossier.status),
    objetVerrouille: objetVerrouille(dossier.status),
    modifiable: modifiable(dossier.status),
    remiseLiee: remiseLiee(dossier.status),
  };
}
