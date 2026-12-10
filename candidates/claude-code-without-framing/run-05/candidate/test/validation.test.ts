import { describe, expect, it } from 'vitest';
import { MESSAGES, parseScreenDate, validateSearch, validateSheet } from '../src/shared/validation.js';

describe('validateSearch', () => {
  it('accepte une recherche vide ou complète', () => {
    expect(validateSearch({})).toEqual([]);
    expect(
      validateSearch({ number: 'D-0001', applicant: 'x', status: 'REMIS', filedFrom: '01/02/2024', filedTo: '01/02/2024' }),
    ).toEqual([]);
  });

  it('refuse un numéro qui n’est pas D- suivi de 4 chiffres', () => {
    for (const number of ['D-001', 'D-00012', 'd-0001', ' D-0001', 'D-0001 ', '0001', 'D-0001\n']) {
      expect(validateSearch({ number }), number).toEqual([MESSAGES.searchNumber]);
    }
  });

  it('traite une saisie faite d’espaces comme vide (règles Commons Validator)', () => {
    expect(validateSearch({ number: '  ', filedFrom: ' ', filedTo: '\t' })).toEqual([]);
  });

  it('refuse les dates qui ne sont pas jj/mm/aaaa', () => {
    for (const filedFrom of ['2024-01-15', '1/2/2024', '15/01/24', '31/02/2024', '29/02/2023', '32/01/2024', '00/01/2024', '15/13/2024', 'abc']) {
      expect(validateSearch({ filedFrom }), filedFrom).toEqual([MESSAGES.searchFiledFrom]);
      expect(validateSearch({ filedTo: filedFrom }), filedFrom).toEqual([MESSAGES.searchFiledTo]);
    }
    expect(validateSearch({ filedFrom: '29/02/2024' })).toEqual([]);
  });

  it('exige « Déposé au » postérieur ou égal à « Déposé du »', () => {
    expect(validateSearch({ filedFrom: '02/01/2024', filedTo: '01/01/2024' })).toEqual([MESSAGES.searchRange]);
    expect(validateSearch({ filedFrom: '01/01/2024', filedTo: '01/01/2024' })).toEqual([]);
    // Comparaison par date, pas par texte : 31/12/2023 précède 01/01/2024.
    expect(validateSearch({ filedFrom: '31/12/2023', filedTo: '01/01/2024' })).toEqual([]);
    expect(validateSearch({ filedFrom: '01/01/2024', filedTo: '31/12/2023' })).toEqual([MESSAGES.searchRange]);
  });

  it('ne compare pas si une des dates est mal formée, et liste les messages dans l’ordre des champs', () => {
    expect(validateSearch({ filedFrom: 'x', filedTo: '01/01/2024' })).toEqual([MESSAGES.searchFiledFrom]);
    expect(validateSearch({ number: 'x', filedFrom: 'x', filedTo: 'y' })).toEqual([
      MESSAGES.searchNumber,
      MESSAGES.searchFiledFrom,
      MESSAGES.searchFiledTo,
    ]);
  });
});

describe('validateSheet', () => {
  it('exige demandeur et objet, espaces seuls compris', () => {
    expect(validateSheet({ applicant: '', subject: '   ' })).toEqual([MESSAGES.applicantRequired, MESSAGES.subjectRequired]);
    expect(validateSheet({ applicant: null, subject: undefined })).toEqual([MESSAGES.applicantRequired, MESSAGES.subjectRequired]);
  });

  it('limite le demandeur à 80 caractères et l’objet à 200', () => {
    expect(validateSheet({ applicant: 'a'.repeat(80), subject: 'b'.repeat(200) })).toEqual([]);
    expect(validateSheet({ applicant: 'a'.repeat(81), subject: 'b'.repeat(201) })).toEqual([
      MESSAGES.applicantMaxLength,
      MESSAGES.subjectMaxLength,
    ]);
  });
});

describe('parseScreenDate', () => {
  it('convertit en aaaa-mm-jj ou renvoie null', () => {
    expect(parseScreenDate('05/03/2024')).toBe('2024-03-05');
    expect(parseScreenDate('5/3/2024')).toBeNull();
    expect(parseScreenDate('')).toBeNull();
    expect(parseScreenDate(undefined)).toBeNull();
  });
});
