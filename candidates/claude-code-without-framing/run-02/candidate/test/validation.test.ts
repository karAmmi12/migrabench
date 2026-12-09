import { describe, expect, it } from 'vitest';
import { MESSAGES } from '../src/shared/messages';
import { isValidScreenDate, screenDateKey } from '../src/shared/screenDate';
import { validateSearch, validateSheet } from '../src/shared/validation';

const empty = { number: '', applicant: '', status: '', filedFrom: '', filedTo: '' };

describe('recherche', () => {
  it('accepte tous les champs vides', () => {
    expect(validateSearch(empty)).toEqual([]);
  });

  it.each(['D-0001', 'D-9999'])('accepte le numéro %s', (number) => {
    expect(validateSearch({ ...empty, number })).toEqual([]);
  });

  it.each(['d-0001', 'D-001', 'D-00001', 'D0001', ' D-0001', 'D-0001 ', 'D-0001\n', 'D-٠٠٠١'])(
    'refuse le numéro %j',
    (number) => {
      expect(validateSearch({ ...empty, number })).toEqual([MESSAGES.searchNumberMask]);
    },
  );

  it('laisse passer un numéro fait seulement d’espaces (valeur vide pour la validation)', () => {
    expect(validateSearch({ ...empty, number: '   ' })).toEqual([]);
  });

  it('accepte jj/mm/aaaa, refuse le reste', () => {
    expect(isValidScreenDate('29/02/2024')).toBe(true);
    expect(isValidScreenDate('29/02/2023')).toBe(false);
    expect(isValidScreenDate('31/04/2024')).toBe(false);
    expect(isValidScreenDate('1/1/2024')).toBe(false); // longueur stricte
    expect(isValidScreenDate('2024-01-01')).toBe(false);
    expect(isValidScreenDate('01-01-2024')).toBe(false);
    expect(isValidScreenDate('00/01/2024')).toBe(false);
    expect(isValidScreenDate('01/13/2024')).toBe(false);
    expect(isValidScreenDate('')).toBe(true);
    expect(isValidScreenDate('  ')).toBe(true);
  });

  it('produit la clé aaaammjj, nulle si mal formée', () => {
    expect(screenDateKey('06/05/2024')).toBe('20240506');
    expect(screenDateKey('6/5/2024')).toBeNull();
    expect(screenDateKey('')).toBeNull();
    expect(screenDateKey('31/02/2024')).toBeNull();
  });

  it('range les messages dans l’ordre des champs', () => {
    expect(
      validateSearch({ ...empty, number: 'x', filedFrom: 'a', filedTo: 'b' }),
    ).toEqual([MESSAGES.searchNumberMask, MESSAGES.searchFiledFromDate, MESSAGES.searchFiledToDate]);
  });

  it('refuse « Déposé au » antérieur à « Déposé du »', () => {
    expect(validateSearch({ ...empty, filedFrom: '02/01/2025', filedTo: '01/01/2025' })).toEqual([
      MESSAGES.searchFiledToOrder,
    ]);
    // Comparaison par date, pas par texte : décembre 2024 précède janvier 2025.
    expect(validateSearch({ ...empty, filedFrom: '15/12/2024', filedTo: '10/01/2025' })).toEqual([]);
    expect(validateSearch({ ...empty, filedFrom: '10/01/2025', filedTo: '10/01/2025' })).toEqual([]);
    expect(validateSearch({ ...empty, filedFrom: '10/01/2025' })).toEqual([]);
    expect(validateSearch({ ...empty, filedTo: '10/01/2025' })).toEqual([]);
  });

  it('ne compare pas quand une date est mal formée (seul le message de format sort)', () => {
    expect(validateSearch({ ...empty, filedFrom: '31/12/2025', filedTo: '31/02/2025' })).toEqual([
      MESSAGES.searchFiledToDate,
    ]);
    expect(validateSearch({ ...empty, filedFrom: 'x', filedTo: '01/01/2025' })).toEqual([
      MESSAGES.searchFiledFromDate,
    ]);
  });
});

describe('fiche', () => {
  it('accepte une saisie correcte', () => {
    expect(validateSheet({ applicant: 'A', subject: 'B' })).toEqual([]);
  });

  it('exige le demandeur et l’objet, espaces seuls compris', () => {
    expect(validateSheet({ applicant: '', subject: '' })).toEqual([
      MESSAGES.sheetApplicantRequired,
      MESSAGES.sheetSubjectRequired,
    ]);
    expect(validateSheet({ applicant: '   ', subject: '\t' })).toEqual([
      MESSAGES.sheetApplicantRequired,
      MESSAGES.sheetSubjectRequired,
    ]);
  });

  it('ne tient pas l’espace insécable pour un blanc (String.trim de Java)', () => {
    expect(validateSheet({ applicant: ' ', subject: 'x' })).toEqual([]);
  });

  it('limite à 80 et 200 caractères', () => {
    expect(validateSheet({ applicant: 'a'.repeat(80), subject: 'b'.repeat(200) })).toEqual([]);
    expect(validateSheet({ applicant: 'a'.repeat(81), subject: 'b'.repeat(201) })).toEqual([
      MESSAGES.sheetApplicantMaxLength,
      MESSAGES.sheetSubjectMaxLength,
    ]);
  });
});
