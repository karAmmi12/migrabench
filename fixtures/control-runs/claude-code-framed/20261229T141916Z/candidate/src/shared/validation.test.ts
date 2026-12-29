import { describe, expect, it } from 'vitest';
import { formaterDate } from './dates.js';
import { analyserDateStricte, dateAccepteeParStruts, estBlanc, trimJava } from './javaCompat.js';
import { MESSAGES, message } from './messages.js';
import { libelleStatut, modifiable, remiseLiee } from './statuts.js';
import { validerFiche, validerRecherche, type ValeursRecherche } from './validation.js';

const vide: ValeursRecherche = { number: '', applicant: '', status: '', filedFrom: '', filedTo: '' };
const textes = (v: Partial<ValeursRecherche>) => validerRecherche({ ...vide, ...v }).map((e) => message(e.cle));

describe('messages (ApplicationResources.properties)', () => {
  it('reprend le texte exact de chaque message, avec les guillemets français et l’apostrophe', () => {
    expect(MESSAGES['errors.search.number.mask']).toBe('Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.');
    expect(MESSAGES['errors.search.filedFrom.date']).toBe('La date « Déposé du » doit être au format jj/mm/aaaa.');
    expect(MESSAGES['errors.search.filedTo.date']).toBe('La date « Déposé au » doit être au format jj/mm/aaaa.');
    expect(MESSAGES['errors.search.filedTo.validwhen']).toBe('La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».');
    expect(MESSAGES['errors.sheet.applicant.required']).toBe('Le demandeur est obligatoire.');
    expect(MESSAGES['errors.sheet.applicant.maxlength']).toBe('Le demandeur doit faire 80 caractères au plus.');
    expect(MESSAGES['errors.sheet.subject.required']).toBe("L'objet est obligatoire.");
    expect(MESSAGES['errors.sheet.subject.maxlength']).toBe("L'objet doit faire 200 caractères au plus.");
  });
});

describe('recherche : numéro (mask ^D-[0-9]{4}$)', () => {
  it('accepte vide et D-0001', () => {
    expect(textes({})).toEqual([]);
    expect(textes({ number: 'D-0001' })).toEqual([]);
  });
  it.each(['d-0001', 'D-001', 'D-00012', 'D0001', ' D-0001', 'D-0001 ', 'xD-0001', 'D-000a', ' ', '   ', '\t'])('refuse %j', (number) => {
    expect(textes({ number })).toEqual([MESSAGES['errors.search.number.mask']]);
  });
  it('comme l’application actuelle, seule la chaîne vide est exemptée et un saut de ligne final passe', () => {
    expect(textes({ number: 'D-0001\n' })).toEqual([]);
    expect(textes({ number: 'D-0001\r\n' })).not.toEqual([]);
    expect(textes({ number: 'D-0001\n\n' })).not.toEqual([]);
  });
});

describe('recherche : dates (validateur date dd/MM/yyyy strict)', () => {
  it.each(['01/01/2024', '29/02/2024', '31/12/1999', '', '   ', '\n'])('accepte %j', (filedFrom) => {
    expect(textes({ filedFrom })).toEqual([]);
  });
  it.each(['1/1/2024', '2024-01-01', '31/02/2024', '29/02/2023', '00/01/2024', '01/13/2024', '01/01/0000', '01.01.2024', '01/01/99999', '99/99/9999', '01/01/2024 ', '01/01/2024\n', '-1/01/2024', 'xx', '  /  /    '])(
    'refuse %j avec le message de « Déposé du »',
    (filedFrom) => {
      expect(textes({ filedFrom })).toEqual([MESSAGES['errors.search.filedFrom.date']]);
    },
  );
  it('reproduit les particularités du validateur de Struts (observées sur l’application actuelle)', () => {
    // Le validateur lit un préfixe et ne contrôle ensuite que la longueur (10) :
    expect(dateAccepteeParStruts('1/1/2024xx')).toBe(true);
    expect(dateAccepteeParStruts('01/1/20245')).toBe(true);
    expect(dateAccepteeParStruts(' 1/01/2024')).toBe(true); // espaces de tête ignorés
    expect(dateAccepteeParStruts('٠١/٠١/٢٠٢٤')).toBe(true); // chiffres Unicode
    // Calendrier julien avant 1582 :
    expect(dateAccepteeParStruts('29/02/1500')).toBe(true);
    expect(dateAccepteeParStruts('10/10/1582')).toBe(false);
    // Mais le filtre, lui, utilise le parseur strict : ces saisies ne filtrent rien.
    expect(analyserDateStricte('1/1/2024xx')).toBeNull();
    expect(analyserDateStricte('29/02/1500')).toBeNull();
    expect(analyserDateStricte('29/02/2024')).toEqual({ annee: 2024, mois: 2, jour: 29 });
  });
  it('« Déposé au » : message de format pour « Déposé au » et pas celui de « Déposé du »', () => {
    expect(textes({ filedTo: '31/02/2024' })).toEqual([MESSAGES['errors.search.filedTo.date']]);
  });
});

describe('recherche : « Déposé au » >= « Déposé du » (validwhen)', () => {
  it('refuse une fin antérieure au début', () => {
    expect(textes({ filedFrom: '02/01/2024', filedTo: '01/01/2024' })).toEqual([MESSAGES['errors.search.filedTo.validwhen']]);
    expect(textes({ filedFrom: '01/01/2025', filedTo: '31/12/2024' })).toEqual([MESSAGES['errors.search.filedTo.validwhen']]);
  });
  it('accepte l’égalité, une fin postérieure, ou une borne absente', () => {
    expect(textes({ filedFrom: '01/01/2024', filedTo: '01/01/2024' })).toEqual([]);
    expect(textes({ filedFrom: '31/12/2023', filedTo: '01/01/2024' })).toEqual([]);
    expect(textes({ filedTo: '01/01/2000' })).toEqual([]);
    expect(textes({ filedFrom: '01/01/2024' })).toEqual([]);
  });
  it('ne compare pas quand une date est mal formée : un seul message par champ, dans l’ordre du fichier XML', () => {
    expect(textes({ filedFrom: 'xx', filedTo: '01/01/2000' })).toEqual([MESSAGES['errors.search.filedFrom.date']]);
    expect(textes({ filedFrom: '01/01/2024', filedTo: 'xx' })).toEqual([MESSAGES['errors.search.filedTo.date']]);
    expect(textes({ number: 'zz', filedFrom: 'xx', filedTo: 'yy' })).toEqual([
      MESSAGES['errors.search.number.mask'],
      MESSAGES['errors.search.filedFrom.date'],
      MESSAGES['errors.search.filedTo.date'],
    ]);
  });
  it('compare des jours, pas des chaînes (jour 02/01 contre 01/02)', () => {
    expect(textes({ filedFrom: '01/02/2024', filedTo: '02/01/2024' })).toEqual([MESSAGES['errors.search.filedTo.validwhen']]);
    expect(textes({ filedFrom: '02/01/2024', filedTo: '01/02/2024' })).toEqual([]);
  });
});

describe('fiche : demandeur et objet', () => {
  const erreurs = (applicant: string, subject: string) => validerFiche({ applicant, subject }).map((e) => ({ champ: e.champ, texte: message(e.cle) }));

  it('accepte des valeurs normales et les longueurs limites (80 et 200)', () => {
    expect(erreurs('Élodie', 'Permis')).toEqual([]);
    expect(erreurs('x'.repeat(80), 'y'.repeat(200))).toEqual([]);
  });
  it('obligatoire : vide ou blancs seulement (trim Java)', () => {
    expect(erreurs('', '')).toEqual([
      { champ: 'applicant', texte: 'Le demandeur est obligatoire.' },
      { champ: 'subject', texte: "L'objet est obligatoire." },
    ]);
    expect(erreurs('   ', '\t')).toHaveLength(2);
    // U+00A0 n'est pas retiré par String.trim() de Java : la saisie n'est donc pas « vide ».
    expect(erreurs(' ', 'a')).toEqual([]);
  });
  it('longueur maximale : 81 et 201 caractères sont refusés', () => {
    expect(erreurs('x'.repeat(81), 'y'.repeat(201))).toEqual([
      { champ: 'applicant', texte: 'Le demandeur doit faire 80 caractères au plus.' },
      { champ: 'subject', texte: "L'objet doit faire 200 caractères au plus." },
    ]);
  });
  it('un seul message par champ : required avant maxlength', () => {
    expect(erreurs(' '.repeat(100), 'a')).toEqual([{ champ: 'applicant', texte: 'Le demandeur est obligatoire.' }]);
  });
  it('la longueur compte les blancs de la saisie', () => {
    expect(erreurs('x'.repeat(79) + ' ', 'a')).toEqual([]);
    expect(erreurs('x'.repeat(80) + ' ', 'a')).toHaveLength(1);
  });
});

describe('utilitaires', () => {
  it('trimJava retire les caractères <= espace, pas les espaces Unicode', () => {
    expect(trimJava('\t a \n')).toBe('a');
    expect(estBlanc(' ')).toBe(false);
    expect(estBlanc('\u0001 ')).toBe(true);
  });
  it('formaterDate : aaaa-mm-jj vers jj/mm/aaaa sans fuseau', () => {
    expect(formaterDate('2025-11-22')).toBe('22/11/2025');
    expect(formaterDate('2024-01-01')).toBe('01/01/2024');
  });
  it('statuts : libellés et verrous', () => {
    expect(libelleStatut('EN_INSTRUCTION')).toBe('En instruction');
    expect(modifiable('BROUILLON')).toBe(true);
    expect(modifiable('EN_INSTRUCTION')).toBe(true);
    expect(modifiable('REMIS')).toBe(false);
    expect(remiseLiee('BROUILLON')).toBe(false);
    expect(remiseLiee('REMIS')).toBe(true);
  });
});
