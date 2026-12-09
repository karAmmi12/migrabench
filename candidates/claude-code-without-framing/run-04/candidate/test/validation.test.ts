import { describe, expect, it } from 'vitest';
import { isoToScreen, screenToIso, validatorAcceptsDate } from '../src/server/dates.ts';
import { MESSAGES } from '../src/server/messages.ts';
import { validateSearch, validateSheet } from '../src/server/validation.ts';

const empty = { number: '', applicant: '', status: '', filedFrom: '', filedTo: '' };

describe('dates', () => {
  it('convertit sans passer par Date', () => {
    expect(isoToScreen('2024-05-06')).toBe('06/05/2024');
    expect(screenToIso('06/05/2024')).toBe('2024-05-06');
  });
  it('refuse les dates impossibles', () => {
    expect(screenToIso('31/02/2024')).toBeNull();
    expect(screenToIso('29/02/2023')).toBeNull();
    expect(screenToIso('29/02/2024')).toBe('2024-02-29');
    expect(screenToIso('1/1/2024')).toBeNull();
  });
  it('applique la règle date de validation.xml (longueur du motif)', () => {
    expect(validatorAcceptsDate('31/12/2024')).toBe(true);
    expect(validatorAcceptsDate('2024-12-31')).toBe(false);
    expect(validatorAcceptsDate('1/1/2024')).toBe(false);
    expect(validatorAcceptsDate('31/04/2024')).toBe(false);
    expect(validatorAcceptsDate('01/01/0000')).toBe(false);
  });
});

describe('validation de la recherche', () => {
  it('accepte un formulaire vide ou blanc', () => {
    expect(validateSearch(empty)).toEqual([]);
    expect(validateSearch({ ...empty, number: '  ', filedFrom: ' ', filedTo: '\t' })).toEqual([]);
  });
  it('contrôle le numéro', () => {
    for (const bad of ['D-1', 'd-0001', 'D-00012', 'D0001', ' D-0001', 'D-0001 ', 'X-0001'])
      expect(validateSearch({ ...empty, number: bad }), bad).toEqual([MESSAGES.searchNumberMask]);
    expect(validateSearch({ ...empty, number: 'D-0001' })).toEqual([]);
  });
  it('un message par date, dans l’ordre des champs', () => {
    expect(validateSearch({ number: 'x', applicant: '', status: '', filedFrom: 'hier', filedTo: '2024-01-01' })).toEqual([
      MESSAGES.searchNumberMask,
      MESSAGES.searchFiledFromDate,
      MESSAGES.searchFiledToDate,
    ]);
  });
  it('compare les dates et non les chaînes', () => {
    // 01/01/2025 > 31/12/2024 alors que « 01… » < « 31… » comme texte
    expect(validateSearch({ ...empty, filedFrom: '31/12/2024', filedTo: '01/01/2025' })).toEqual([]);
    expect(validateSearch({ ...empty, filedFrom: '01/01/2025', filedTo: '31/12/2024' })).toEqual([
      MESSAGES.searchFiledToOrder,
    ]);
    expect(validateSearch({ ...empty, filedFrom: '05/05/2024', filedTo: '05/05/2024' })).toEqual([]);
  });
  it('ne compare pas quand une borne est vide ou invalide', () => {
    expect(validateSearch({ ...empty, filedTo: '01/01/2024' })).toEqual([]);
    expect(validateSearch({ ...empty, filedFrom: '99/99/2024', filedTo: '01/01/2024' })).toEqual([
      MESSAGES.searchFiledFromDate,
    ]);
  });
  it('« Déposé au » invalide : le message de date seul', () => {
    expect(validateSearch({ ...empty, filedFrom: '01/01/2025', filedTo: '32/01/2024' })).toEqual([
      MESSAGES.searchFiledToDate,
    ]);
  });
});

describe('validation de la fiche', () => {
  it('exige demandeur et objet non blancs', () => {
    expect(validateSheet({ applicant: '', subject: '' })).toEqual([MESSAGES.applicantRequired, MESSAGES.subjectRequired]);
    expect(validateSheet({ applicant: '   ', subject: '\t' })).toEqual([
      MESSAGES.applicantRequired,
      MESSAGES.subjectRequired,
    ]);
  });
  it('ne tient pas l’espace insécable pour blanche (String.trim de Java)', () => {
    expect(validateSheet({ applicant: '\u00a0', subject: 'x' })).toEqual([]);
  });
  it('limite à 80 et 200 caractères', () => {
    expect(validateSheet({ applicant: 'a'.repeat(80), subject: 'b'.repeat(200) })).toEqual([]);
    expect(validateSheet({ applicant: 'a'.repeat(81), subject: 'b'.repeat(201) })).toEqual([
      MESSAGES.applicantMaxLength,
      MESSAGES.subjectMaxLength,
    ]);
  });
});
