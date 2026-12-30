import { describe, expect, it } from 'vitest';
import { MESSAGES } from '../shared/messages.ts';
import { parseScreenDate, validateSearch, validateSheet } from '../shared/validation.ts';

describe('recherche', () => {
  it('accepte une saisie entièrement vide', () => {
    expect(validateSearch({})).toEqual({ errors: [], criteria: {} });
  });

  it('exige D- suivi de 4 chiffres, et ignore un numéro blanc', () => {
    for (const bad of ['D-1', 'd-0001', 'D-00012', ' D-0001', 'D-0001\n', '0001', 'D-０００１']) {
      expect(validateSearch({ number: bad }).errors, bad).toEqual([MESSAGES.searchNumberMask]);
    }
    expect(validateSearch({ number: 'D-0001' }).errors).toEqual([]);
    expect(validateSearch({ number: '  ' }).errors).toEqual([]);
  });

  it('exige jj/mm/aaaa strict et une date qui existe', () => {
    for (const bad of ['1/1/2024', '2024-01-01', '31/02/2024', '29/02/2023', '00/01/2024', '01/13/2024', '01/01/24', ' 01/01/2024']) {
      expect(validateSearch({ filedFrom: bad }).errors, bad).toEqual([MESSAGES.searchFiledFromDate]);
      expect(validateSearch({ filedTo: bad }).errors, bad).toEqual([MESSAGES.searchFiledToDate]);
    }
    expect(parseScreenDate('29/02/2024')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(validateSearch({ filedFrom: '31/12/2024' }).criteria.filedFrom).toBe('2024-12-31');
  });

  it('refuse « Déposé au » avant « Déposé du », bornes incluses', () => {
    expect(validateSearch({ filedFrom: '02/01/2024', filedTo: '01/01/2024' }).errors).toEqual([MESSAGES.searchFiledToOrder]);
    expect(validateSearch({ filedFrom: '01/01/2024', filedTo: '01/01/2024' }).errors).toEqual([]);
    expect(validateSearch({ filedFrom: '31/12/2023', filedTo: '01/01/2024' }).errors).toEqual([]);
  });

  it("ne signale pas l'ordre quand une des dates est mal formée, ni les deux erreurs de « Déposé au »", () => {
    expect(validateSearch({ filedFrom: 'x', filedTo: '01/01/2024' }).errors).toEqual([MESSAGES.searchFiledFromDate]);
    expect(validateSearch({ filedFrom: '01/01/2024', filedTo: 'x' }).errors).toEqual([MESSAGES.searchFiledToDate]);
  });

  it('range les erreurs dans l’ordre des champs', () => {
    expect(validateSearch({ number: 'x', filedFrom: 'y', filedTo: 'z' }).errors).toEqual([
      MESSAGES.searchNumberMask,
      MESSAGES.searchFiledFromDate,
      MESSAGES.searchFiledToDate,
    ]);
  });
});

describe('fiche', () => {
  it('exige demandeur et objet, espaces seuls compris', () => {
    expect(validateSheet('', '')).toEqual([MESSAGES.sheetApplicantRequired, MESSAGES.sheetSubjectRequired]);
    expect(validateSheet('   ', ' \t')).toEqual([MESSAGES.sheetApplicantRequired, MESSAGES.sheetSubjectRequired]);
  });

  it('limite à 80 et 200 caractères, sans rogner les espaces', () => {
    expect(validateSheet('a'.repeat(80), 'b'.repeat(200))).toEqual([]);
    expect(validateSheet('a'.repeat(81), 'b'.repeat(201))).toEqual([
      MESSAGES.sheetApplicantMaxLength,
      MESSAGES.sheetSubjectMaxLength,
    ]);
    expect(validateSheet(` ${'a'.repeat(80)}`, 'x')).toEqual([MESSAGES.sheetApplicantMaxLength]);
  });
});
