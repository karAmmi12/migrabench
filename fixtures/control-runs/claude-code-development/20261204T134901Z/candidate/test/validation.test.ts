import { describe, expect, it } from 'vitest';
import { MESSAGES } from '../src/shared/messages';
import { isoToScreen, toView } from '../src/shared/dossier';
import { javaTrim } from '../src/shared/text';
import {
  parseScreenDate,
  screenDateToIso,
  validateSearch,
  validateSheet,
} from '../src/shared/validation';

const empty = { number: '', applicant: '', status: '', filedFrom: '', filedTo: '' };

describe('validation de la recherche', () => {
  it('accepte une saisie vide : tous les champs sont facultatifs', () => {
    expect(validateSearch(empty)).toEqual([]);
  });

  it('exige D- suivi de 4 chiffres pour le numéro', () => {
    expect(validateSearch({ ...empty, number: 'D-0001' })).toEqual([]);
    for (const bad of ['d-0001', 'D-001', 'D-00001', 'D0001', 'D-000a', ' D-0001', 'D-0001 ']) {
      expect(validateSearch({ ...empty, number: bad })).toEqual([MESSAGES.searchNumberMask]);
    }
  });

  it('ne contrôle pas un numéro composé seulement de blancs (comme Struts)', () => {
    expect(validateSearch({ ...empty, number: '   ' })).toEqual([]);
    // L'espace insécable n'est pas un blanc pour Java : il est refusé.
    expect(validateSearch({ ...empty, number: ' ' })).toEqual([MESSAGES.searchNumberMask]);
  });

  it('exige des dates jj/mm/aaaa réelles', () => {
    expect(validateSearch({ ...empty, filedFrom: '29/02/2024', filedTo: '01/03/2024' })).toEqual(
      [],
    );
    for (const bad of ['29/02/2023', '31/04/2024', '1/1/2024', '2024-01-01', '01/01/24', '00/01/2024', '01/13/2024', '01/01/0000', 'ab/cd/efgh', '01/01/2024x']) {
      expect(validateSearch({ ...empty, filedFrom: bad })).toEqual([MESSAGES.searchFiledFromDate]);
      expect(validateSearch({ ...empty, filedTo: bad })).toEqual([MESSAGES.searchFiledToDate]);
    }
  });

  it('ignore une date composée seulement de blancs', () => {
    expect(validateSearch({ ...empty, filedFrom: '  ', filedTo: ' ' })).toEqual([]);
  });

  it('refuse « Déposé au » avant « Déposé du », égalité permise', () => {
    expect(validateSearch({ ...empty, filedFrom: '10/05/2024', filedTo: '09/05/2024' })).toEqual([
      MESSAGES.searchFiledToOrder,
    ]);
    expect(validateSearch({ ...empty, filedFrom: '10/05/2024', filedTo: '10/05/2024' })).toEqual(
      [],
    );
    expect(validateSearch({ ...empty, filedFrom: '31/12/2023', filedTo: '01/01/2024' })).toEqual(
      [],
    );
  });

  it("n'ajoute pas l'erreur d'ordre quand une des dates est mal formée", () => {
    expect(validateSearch({ ...empty, filedFrom: 'x', filedTo: '01/01/2020' })).toEqual([
      MESSAGES.searchFiledFromDate,
    ]);
    expect(validateSearch({ ...empty, filedFrom: '01/01/2020', filedTo: 'x' })).toEqual([
      MESSAGES.searchFiledToDate,
    ]);
  });

  it("garde l'ordre des champs dans les messages", () => {
    expect(
      validateSearch({ ...empty, number: 'x', filedFrom: 'y', filedTo: 'z' }),
    ).toEqual([MESSAGES.searchNumberMask, MESSAGES.searchFiledFromDate, MESSAGES.searchFiledToDate]);
  });

  it('a les messages exacts de l\'application actuelle', () => {
    expect(MESSAGES.searchNumberMask).toBe(
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
    );
    expect(MESSAGES.searchFiledToOrder).toBe(
      'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
    );
  });
});

describe('validation de la fiche', () => {
  it('exige le demandeur et l\'objet, blancs seuls compris', () => {
    expect(validateSheet({ applicant: '', subject: '' })).toEqual([
      MESSAGES.sheetApplicantRequired,
      MESSAGES.sheetSubjectRequired,
    ]);
    expect(validateSheet({ applicant: '   ', subject: '\t' })).toEqual([
      MESSAGES.sheetApplicantRequired,
      MESSAGES.sheetSubjectRequired,
    ]);
  });

  it('limite à 80 et 200 caractères', () => {
    expect(validateSheet({ applicant: 'a'.repeat(80), subject: 'b'.repeat(200) })).toEqual([]);
    expect(validateSheet({ applicant: 'a'.repeat(81), subject: 'b'.repeat(201) })).toEqual([
      MESSAGES.sheetApplicantMaxLength,
      MESSAGES.sheetSubjectMaxLength,
    ]);
  });

  it('compte comme Java : en unités UTF-16', () => {
    expect(validateSheet({ applicant: '😀'.repeat(40), subject: 'x' })).toEqual([]);
    expect(validateSheet({ applicant: '😀'.repeat(41), subject: 'x' })).toEqual([
      MESSAGES.sheetApplicantMaxLength,
    ]);
  });

  it("n'enlève pas les espaces d'une saisie valide", () => {
    expect(validateSheet({ applicant: '  Jean  ', subject: ' x ' })).toEqual([]);
  });
});

describe('dates', () => {
  it('convertit sans fuseau horaire', () => {
    expect(isoToScreen('2024-05-06')).toBe('06/05/2024');
    expect(screenDateToIso('06/05/2024')).toBe('2024-05-06');
    expect(screenDateToIso('')).toBeNull();
    expect(parseScreenDate('31/12/1999')).toEqual({ year: 1999, month: 12, day: 31 });
  });

  it('sait les années bissextiles', () => {
    expect(parseScreenDate('29/02/2000')).not.toBeNull();
    expect(parseScreenDate('29/02/1900')).toBeNull();
  });

  it('javaTrim ne retire que <= U+0020', () => {
    expect(javaTrim(' \t\n x  ')).toBe('x  ');
  });

  it("calcule les verrous de chaque statut", () => {
    const base = { number: 'D-1', applicant: 'a', subject: 's', filedOn: '2024-01-02', submittedOn: null };
    expect(toView({ ...base, status: 'BROUILLON' })).toMatchObject({ applicantLocked: false, subjectLocked: false, editable: true, submissionLinked: false });
    expect(toView({ ...base, status: 'EN_INSTRUCTION' })).toMatchObject({ applicantLocked: true, subjectLocked: false, editable: true, submissionLinked: true });
    expect(toView({ ...base, status: 'REMIS', submittedOn: '2024-02-03' })).toMatchObject({ applicantLocked: true, subjectLocked: true, editable: false, submissionLinked: true, submittedOn: '03/02/2024' });
  });
});
