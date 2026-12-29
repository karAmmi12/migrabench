/**
 * Règles de saisie, portées de legacy-app/.../WEB-INF/validation.xml (seule
 * source de règles : le service métier du legacy ne valide rien).
 *
 * Moteur du validateur de Struts : pour un champ, les contrôles s'exécutent
 * dans l'ordre et le premier qui échoue arrête le champ (un seul message par
 * champ) ; les champs sont parcourus dans l'ordre du fichier XML, pas dans
 * celui de la page. Chaque contrôle porte sa propre règle d'exemption des
 * valeurs vides, car elle diffère d'un validateur à l'autre (voir plus bas).
 */
import { analyserDateStricte, dateAccepteeParStruts, estBlanc } from './javaCompat.js';
import type { CleMessage } from './messages.js';

export type ChampRecherche = 'number' | 'applicant' | 'status' | 'filedFrom' | 'filedTo';
export type ChampFiche = 'applicant' | 'subject';

export interface ValeursRecherche {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

export interface ValeursFiche {
  applicant: string;
  subject: string;
}

export interface ErreurValidation<Champ extends string> {
  champ: Champ;
  cle: CleMessage;
}

interface Controle<Valeurs> {
  cle: CleMessage;
  echoue: (valeur: string, valeurs: Valeurs) => boolean;
}

interface ChampValide<Champ extends string, Valeurs> {
  champ: Champ;
  controles: Controle<Valeurs>[];
}

function valider<Champ extends string, Valeurs extends { [K in Champ]: string }>(
  champs: ChampValide<Champ, Valeurs>[],
  valeurs: Valeurs,
): ErreurValidation<Champ>[] {
  const erreurs: ErreurValidation<Champ>[] = [];
  for (const { champ, controles } of champs) {
    const valeur = valeurs[champ] ?? '';
    const echec = controles.find((c) => c.echoue(valeur, valeurs));
    if (echec) erreurs.push({ champ, cle: echec.cle });
  }
  return erreurs;
}

/** Clé aaaammjj de SearchForm.getFiledFromKey/getFiledToKey, null si vide ou mal formée. */
function cleDate(valeur: string): number | null {
  const date = analyserDateStricte(valeur);
  return date ? date.annee * 10000 + date.mois * 100 + date.jour : null;
}

const REGLES_RECHERCHE: ChampValide<ChampRecherche, ValeursRecherche>[] = [
  {
    champ: 'number',
    controles: [
      {
        cle: 'errors.search.number.mask',
        // mask ^D-[0-9]{4}$. Observé sur l'application actuelle : seule la
        // chaîne vide est exemptée (« ␠ » est refusé) et le « $ » accepte un
        // saut de ligne final (style Perl : « D-0001\n » passe).
        echoue: (v) => v !== '' && !/^D-[0-9]{4}\n?$/.test(v),
      },
    ],
  },
  {
    champ: 'filedFrom',
    controles: [
      {
        cle: 'errors.search.filedFrom.date',
        echoue: (v) => !estBlanc(v) && !dateAccepteeParStruts(v),
      },
    ],
  },
  {
    champ: 'filedTo',
    controles: [
      {
        cle: 'errors.search.filedTo.date',
        echoue: (v) => !estBlanc(v) && !dateAccepteeParStruts(v),
      },
      {
        // validwhen : ((filedFromKey == null) or ((filedToKey == null) or (filedToKey >= filedFromKey)))
        cle: 'errors.search.filedTo.validwhen',
        echoue: (v, valeurs) => {
          const debut = cleDate(valeurs.filedFrom);
          const fin = cleDate(v);
          return debut !== null && fin !== null && fin < debut;
        },
      },
    ],
  },
];

const REGLES_FICHE: ChampValide<ChampFiche, ValeursFiche>[] = [
  {
    champ: 'applicant',
    controles: [
      { cle: 'errors.sheet.applicant.required', echoue: (v) => estBlanc(v) },
      { cle: 'errors.sheet.applicant.maxlength', echoue: (v) => v.length > 80 },
    ],
  },
  {
    champ: 'subject',
    controles: [
      { cle: 'errors.sheet.subject.required', echoue: (v) => estBlanc(v) },
      { cle: 'errors.sheet.subject.maxlength', echoue: (v) => v.length > 200 },
    ],
  },
];

/** validation.xml, formulaire searchForm (tous les champs sont facultatifs). */
export function validerRecherche(valeurs: ValeursRecherche): ErreurValidation<ChampRecherche>[] {
  return valider(REGLES_RECHERCHE, valeurs);
}

/** validation.xml, formulaire dossierForm. */
export function validerFiche(valeurs: ValeursFiche): ErreurValidation<ChampFiche>[] {
  return valider(REGLES_FICHE, valeurs);
}
