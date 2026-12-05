import { isStatus, type Dossier, type ScreenData, type SearchRow } from '../shared/dossier.js';
import { MESSAGES } from '../shared/messages.js';
import { HttpError } from './errors.js';
import type { LegacyClient, LegacySearch } from './legacy.js';
import type { User } from './users.js';
import { dateKey, isBlank, keyToIso, searchValuesOf, validateSearch, validateSheet } from './validation.js';

/** Données d'un écran. Les écrans de la fiche et de la remise lisent le dossier `number`. */
export interface Screens {
  search(query: Record<string, unknown>): Promise<ScreenData & { kind: 'search' }>;
  fiche(number: unknown): Promise<ScreenData & { kind: 'fiche' }>;
  remise(number: unknown, user: User): Promise<ScreenData & { kind: 'remise' }>;
  save(number: unknown, applicant: string, subject: string): Promise<{ errors: string[]; dossier: Dossier }>;
  submit(number: unknown, user: User): Promise<Dossier>;
}

const numberOf = (value: unknown): string => (typeof value === 'string' ? value : '');

const toRow = (d: Dossier): SearchRow => ({
  number: d.number,
  applicant: d.applicant,
  subject: d.subject,
  status: d.status,
  filedOn: d.filedOn,
});

export function createScreens(legacy: LegacyClient): Screens {
  return {
    async search(query) {
      const values = searchValuesOf(query);
      const errors = validateSearch(values);
      if (errors.length > 0) {
        return { kind: 'search', errors, results: null };
      }
      // Comme SearchAction : un critère vide n'en est pas un (sans rogner les espaces),
      // un statut inconnu et une date vide sont ignorés.
      const criteria: LegacySearch = {};
      if (values.number !== '') criteria.number = values.number;
      if (values.applicant !== '') criteria.applicant = values.applicant;
      if (isStatus(values.status)) criteria.status = values.status;
      const from = isBlank(values.filedFrom) ? null : dateKey(values.filedFrom);
      const to = isBlank(values.filedTo) ? null : dateKey(values.filedTo);
      if (from !== null) criteria.filedFrom = keyToIso(from);
      if (to !== null) criteria.filedTo = keyToIso(to);
      const found = await legacy.search(criteria);
      return { kind: 'search', errors: [], results: found.map(toRow) };
    },

    async fiche(number) {
      return { kind: 'fiche', dossier: await legacy.read(numberOf(number)) };
    },

    async remise(number, user) {
      return { kind: 'remise', dossier: await legacy.read(numberOf(number)), canSubmit: user.role === 'instructeur' };
    },

    async save(number, applicant, subject) {
      const id = numberOf(number);
      const errors = validateSheet(applicant, subject);
      if (errors.length > 0) {
        // Comme /ficheSaisie.do : la saisie est gardée, le dossier est relu pour son statut.
        return { errors, dossier: await legacy.read(id) };
      }
      return { errors: [], dossier: await legacy.update(id, applicant, subject) };
    },

    async submit(number, user) {
      // L'écran actuel ne cache le bouton qu'aux agents ; ici le serveur refuse aussi la requête.
      if (user.role !== 'instructeur') {
        throw new HttpError(403, MESSAGES.submissionReserved);
      }
      return legacy.submit(numberOf(number));
    },
  };
}
