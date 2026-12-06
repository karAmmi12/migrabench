import { describe, expect, it } from 'vitest';
import { MESSAGES } from '../src/shared/messages.js';
import { dateKey, isBlank, validateSearch, validateSheet } from '../src/server/validation.js';

const search = (over: Partial<Record<'number' | 'applicant' | 'status' | 'filedFrom' | 'filedTo', string>>) =>
  validateSearch({ number: '', applicant: '', status: '', filedFrom: '', filedTo: '', ...over });

describe('recherche', () => {
  it('accepte une recherche vide', () => expect(search({})).toEqual([]));

  it('refuse un numéro mal formé, accepte D-0001', () => {
    expect(search({ number: 'D-0001' })).toEqual([]);
    for (const bad of ['d-0001', 'D-001', 'D-00012', '0001', ' D-0001', 'D-0001 ', 'D-000١']) {
      expect(search({ number: bad })).toEqual([MESSAGES.searchNumber]);
    }
  });

  it('ignore un champ fait seulement d\'espaces, comme Struts', () => {
    expect(search({ number: '  ', filedFrom: ' ', filedTo: '\t' })).toEqual([]);
  });

  it('exige jj/mm/aaaa strict et une vraie date', () => {
    expect(search({ filedFrom: '29/02/2024' })).toEqual([]);
    for (const bad of ['1/1/2024', '2024-01-01', '31/04/2024', '29/02/2023', '00/01/2024', '01/13/2024', '01/01/24', '01/01/0000']) {
      expect(search({ filedFrom: bad })).toEqual([MESSAGES.searchFiledFrom]);
      expect(search({ filedTo: bad })).toEqual([MESSAGES.searchFiledTo]);
    }
  });

  it('compare les dates, bornes égales acceptées', () => {
    expect(search({ filedFrom: '01/03/2024', filedTo: '01/03/2024' })).toEqual([]);
    expect(search({ filedFrom: '02/03/2024', filedTo: '01/03/2024' })).toEqual([MESSAGES.searchRange]);
    expect(search({ filedFrom: '01/01/2024', filedTo: '31/12/2023' })).toEqual([MESSAGES.searchRange]);
  });

  it('une date mal formée ne produit que son propre message', () => {
    expect(search({ filedFrom: 'x', filedTo: '01/01/2024' })).toEqual([MESSAGES.searchFiledFrom]);
    expect(search({ filedFrom: '01/01/2024', filedTo: 'x' })).toEqual([MESSAGES.searchFiledTo]);
  });

  it('liste les messages dans l\'ordre des champs', () => {
    expect(search({ number: 'x', filedFrom: 'y', filedTo: 'z' })).toEqual([
      MESSAGES.searchNumber,
      MESSAGES.searchFiledFrom,
      MESSAGES.searchFiledTo,
    ]);
  });

  it('clé de date', () => expect(dateKey('06/05/2024')).toBe('20240506'));
});

describe('fiche', () => {
  it('exige demandeur et objet, espaces seuls compris', () => {
    expect(validateSheet('', ' ')).toEqual([MESSAGES.applicantRequired, MESSAGES.subjectRequired]);
  });

  it('limite à 80 et 200 caractères, sans rogner', () => {
    expect(validateSheet('a'.repeat(80), 'b'.repeat(200))).toEqual([]);
    expect(validateSheet('a'.repeat(81), 'b'.repeat(201))).toEqual([MESSAGES.applicantMaxlength, MESSAGES.subjectMaxlength]);
    expect(validateSheet(' '.repeat(1) + 'a'.repeat(80), 'x')).toEqual([MESSAGES.applicantMaxlength]);
  });

  it('isBlank suit String.trim de Java (jusqu\'à U+0020)', () => {
    expect(isBlank(' \t\n')).toBe(true);
    expect(isBlank(' ')).toBe(false);
  });
});
