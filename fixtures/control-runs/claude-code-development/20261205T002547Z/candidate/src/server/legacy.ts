import { isStatus, type Dossier } from '../shared/dossier.js';
import { HttpError } from './errors.js';

/** Critères transmis à l'API interne : seuls les critères présents sont donnés, dates en aaaa-mm-jj. */
export interface LegacySearch {
  number?: string;
  applicant?: string;
  status?: string;
  filedFrom?: string;
  filedTo?: string;
}

export interface LegacyClient {
  search(criteria: LegacySearch): Promise<Dossier[]>;
  read(number: string): Promise<Dossier>;
  update(number: string, applicant: string, subject: string): Promise<Dossier>;
  submit(number: string): Promise<Dossier>;
}

const TIMEOUT_MS = 10_000;
/** Un numéro n'a ni « / » ni caractère de contrôle : tout le reste est « inconnu » sans appeler l'API. */
const SAFE_NUMBER = /^[A-Za-z0-9._-]{1,40}$/;

function toDossier(value: unknown): Dossier {
  const v = value as Record<string, unknown> | null;
  if (
    !v ||
    typeof v['number'] !== 'string' ||
    typeof v['applicant'] !== 'string' ||
    typeof v['subject'] !== 'string' ||
    !isStatus(v['status']) ||
    typeof v['filedOn'] !== 'string' ||
    (v['submittedOn'] !== null && v['submittedOn'] !== undefined && typeof v['submittedOn'] !== 'string')
  ) {
    throw new HttpError(502, "Réponse inattendue de l'application actuelle");
  }
  return {
    number: v['number'],
    applicant: v['applicant'],
    subject: v['subject'],
    status: v['status'],
    filedOn: v['filedOn'],
    submittedOn: (v['submittedOn'] as string | null | undefined) ?? null,
  };
}

export function createLegacyClient(baseUrl: string, fetchImpl: typeof fetch = fetch): LegacyClient {
  async function call(method: string, path: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/api${path}`, {
        method,
        headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
        body: body === undefined ? null : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new HttpError(502, "L'application actuelle ne répond pas");
    }
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      // corps absent ou illisible : traité selon le statut
    }
    if (response.ok) {
      if (json === null) {
        throw new HttpError(502, "Réponse inattendue de l'application actuelle");
      }
      return json;
    }
    const message = typeof (json as { error?: unknown } | null)?.error === 'string' ? (json as { error: string }).error : '';
    if (response.status === 404) {
      throw new HttpError(404, message || 'Not found');
    }
    if (response.status === 409) {
      throw new HttpError(409, message || 'Conflict');
    }
    throw new HttpError(502, "L'application actuelle a refusé la requête");
  }

  const path = (number: string): string => {
    if (!SAFE_NUMBER.test(number)) {
      throw new HttpError(404, `Unknown dossier ${number}`);
    }
    return `/dossiers/${encodeURIComponent(number)}`;
  };

  return {
    async search(criteria) {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(criteria)) {
        if (value !== undefined) {
          query.set(key, value);
        }
      }
      const json = (await call('GET', `/dossiers?${query.toString()}`)) as { dossiers?: unknown };
      if (!Array.isArray(json.dossiers)) {
        throw new HttpError(502, "Réponse inattendue de l'application actuelle");
      }
      return json.dossiers.map(toDossier);
    },
    async read(number) {
      return toDossier(await call('GET', path(number)));
    },
    async update(number, applicant, subject) {
      return toDossier(await call('PUT', path(number), { applicant, subject }));
    },
    async submit(number) {
      return toDossier(await call('POST', `${path(number)}/remise`));
    },
  };
}
