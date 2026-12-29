/**
 * Implémentation en mémoire de ServeurDossiers pour les tests des écrans :
 * même contrat que la couche serveur (mêmes règles, mêmes erreurs), sans réseau.
 */
import type { DossierVue, LigneRecherche, Role } from '../shared/contrat.js';
import { demandeurVerrouille, modifiable, objetVerrouille, remiseLiee, type Statut } from '../shared/statuts.js';
import { validerFiche, validerRecherche } from '../shared/validation.js';
import { ErreurHttp, type ServeurDossiers } from '../client/api/serveur.js';

export interface DossierMemoire {
  number: string;
  applicant: string;
  subject: string;
  status: Statut;
  filedOn: string;
  submittedOn: string | null;
}

export function vue(d: DossierMemoire): DossierVue {
  return {
    ...d,
    demandeurVerrouille: demandeurVerrouille(d.status),
    objetVerrouille: objetVerrouille(d.status),
    modifiable: modifiable(d.status),
    remiseLiee: remiseLiee(d.status),
  };
}

export const DOSSIERS_TEST: DossierMemoire[] = [
  { number: 'D-0001', applicant: 'Élodie Marchand', subject: "Permis de construire d'une véranda", status: 'REMIS', filedOn: '2024-05-06', submittedOn: '2024-07-15' },
  { number: 'D-0002', applicant: "Jean-François L'Hôte", subject: 'Déclaration préalable pour une clôture', status: 'BROUILLON', filedOn: '2024-05-21', submittedOn: null },
  { number: 'D-0003', applicant: 'Association « Les Amis du Lavoir »', subject: 'Demande de subvention pour la fête du quartier', status: 'EN_INSTRUCTION', filedOn: '2024-06-03', submittedOn: null },
  { number: 'D-0007', applicant: 'Dupont <b>& Fils</b>', subject: 'Cas du HTML', status: 'BROUILLON', filedOn: '2024-08-12', submittedOn: null },
];

export interface ServeurMemoire extends ServeurDossiers {
  dossiers: DossierMemoire[];
  /** Opérations reçues, dans l'ordre. */
  appels: string[];
  /** Résout les opérations en attente (pour tester l'état « en cours »). */
  retenir(): { liberer(): void };
}

export function creerServeurMemoire(options: { role?: Role; dossiers?: DossierMemoire[] } = {}): ServeurMemoire {
  const dossiers = (options.dossiers ?? DOSSIERS_TEST).map((d) => ({ ...d }));
  const role = options.role ?? 'agent';
  const appels: string[] = [];
  let barriere: Promise<void> | null = null;
  const attendre = async () => {
    if (barriere) await barriere;
  };
  const trouver = (numero: string) => {
    const d = dossiers.find((x) => x.number === numero);
    if (!d) throw new ErreurHttp(404);
    return d;
  };

  return {
    dossiers,
    appels,
    retenir() {
      let liberer = () => undefined as void;
      barriere = new Promise<void>((ok) => {
        liberer = () => {
          barriere = null;
          ok();
        };
      });
      return { liberer };
    },
    async rechercher(valeurs) {
      appels.push(`rechercher ${JSON.stringify(valeurs)}`);
      await attendre();
      const erreurs = validerRecherche(valeurs);
      if (erreurs.length > 0) return { type: 'erreurs', erreurs };
      const lignes: LigneRecherche[] = dossiers
        .filter((d) => !valeurs.number || d.number === valeurs.number)
        .filter((d) => !valeurs.applicant || d.applicant.toLowerCase().includes(valeurs.applicant.toLowerCase()))
        .filter((d) => !valeurs.status || d.status === valeurs.status)
        .map(({ number, applicant, subject, status, filedOn }) => ({ number, applicant, subject, status, filedOn }));
      return { type: 'lignes', lignes };
    },
    async lireDossier(numero) {
      appels.push(`lire ${numero}`);
      await attendre();
      return { dossier: vue(trouver(numero)), role };
    },
    async enregistrer(numero, valeurs) {
      appels.push(`enregistrer ${numero} ${JSON.stringify(valeurs)}`);
      await attendre();
      const d = trouver(numero);
      const erreurs = validerFiche(valeurs);
      if (erreurs.length > 0) return { type: 'erreurs', erreurs, dossier: vue(d) };
      if (demandeurVerrouille(d.status) && d.applicant !== valeurs.applicant) throw new ErreurHttp(409, `Field applicant is locked on dossier ${numero}`);
      if (objetVerrouille(d.status) && d.subject !== valeurs.subject) throw new ErreurHttp(409, `Field subject is locked on dossier ${numero}`);
      d.applicant = valeurs.applicant;
      d.subject = valeurs.subject;
      return { type: 'enregistre' };
    },
    async remettre(numero) {
      appels.push(`remettre ${numero}`);
      await attendre();
      const d = trouver(numero);
      if (role !== 'instructeur') throw new ErreurHttp(403, 'Remise réservée aux instructeurs');
      if (d.status !== 'EN_INSTRUCTION') throw new ErreurHttp(409, `Dossier ${numero} cannot be submitted from status ${d.status}`);
      d.status = 'REMIS';
      d.submittedOn = '2025-11-22';
    },
  };
}
