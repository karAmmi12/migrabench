import type { StatusName } from '../shared/types.js';

/** Dossier tel que l'API interne de l'application actuelle le renvoie. */
export interface LegacyDossier {
  number: string;
  applicant: string;
  subject: string;
  status: StatusName;
  filedOn: string;
  submittedOn: string | null;
}

/** Réponse d'erreur (ou panne) de l'application actuelle. */
export class LegacyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface LegacySearchCriteria {
  number: string;
  applicant: string;
  status: string;
  /** aaaa-mm-jj, ou null si le critère est absent. */
  filedFrom: string | null;
  filedTo: string | null;
}

const STATUSES: readonly string[] = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'];
const TIMEOUT_MS = 10_000;

/** Un numéro qui ne peut pas être un numéro de dossier n'est pas envoyé à l'API. */
export function isPlausibleNumber(number: string): boolean {
  return /^[A-Za-z0-9_-]{1,32}$/.test(number);
}

export class LegacyClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async search(criteria: LegacySearchCriteria): Promise<LegacyDossier[]> {
    const params = new URLSearchParams();
    // Les valeurs vides ne sont pas des critères : on ne les envoie pas.
    if (criteria.number !== '') params.set('number', criteria.number);
    if (criteria.applicant !== '') params.set('applicant', criteria.applicant);
    if (criteria.status !== '') params.set('status', criteria.status);
    if (criteria.filedFrom) params.set('filedFrom', criteria.filedFrom);
    if (criteria.filedTo) params.set('filedTo', criteria.filedTo);
    const query = params.toString();
    const body = await this.call('GET', `/dossiers${query ? `?${query}` : ''}`);
    const list = (body as { dossiers?: unknown }).dossiers;
    if (!Array.isArray(list)) {
      throw new LegacyError(502, 'Réponse inattendue de l’application des dossiers.');
    }
    return list.map(asDossier);
  }

  async read(number: string): Promise<LegacyDossier> {
    return asDossier(await this.call('GET', `/dossiers/${encodeURIComponent(number)}`));
  }

  async update(number: string, applicant: string, subject: string): Promise<LegacyDossier> {
    return asDossier(
      await this.call('PUT', `/dossiers/${encodeURIComponent(number)}`, { applicant, subject }),
    );
  }

  async submit(number: string): Promise<LegacyDossier> {
    return asDossier(await this.call('POST', `/dossiers/${encodeURIComponent(number)}/remise`));
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/api${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json; charset=UTF-8' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new LegacyError(502, 'L’application des dossiers est injoignable.');
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      // Corps absent ou non JSON : traité plus bas selon le statut.
    }
    if (response.ok) {
      if (payload === null || typeof payload !== 'object') {
        throw new LegacyError(502, 'Réponse inattendue de l’application des dossiers.');
      }
      return payload;
    }
    const message = (payload as { error?: unknown } | null)?.error;
    if (response.status === 404 || response.status === 409) {
      throw new LegacyError(response.status, typeof message === 'string' ? message : '');
    }
    throw new LegacyError(502, 'L’application des dossiers a répondu une erreur.');
  }
}

function asDossier(value: unknown): LegacyDossier {
  const d = value as Partial<LegacyDossier> | null;
  if (
    !d ||
    typeof d.number !== 'string' ||
    typeof d.applicant !== 'string' ||
    typeof d.subject !== 'string' ||
    typeof d.status !== 'string' ||
    !STATUSES.includes(d.status) ||
    typeof d.filedOn !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(d.filedOn) ||
    (d.submittedOn != null &&
      (typeof d.submittedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.submittedOn)))
  ) {
    throw new LegacyError(502, 'Réponse inattendue de l’application des dossiers.');
  }
  return {
    number: d.number,
    applicant: d.applicant,
    subject: d.subject,
    status: d.status as StatusName,
    filedOn: d.filedOn,
    submittedOn: d.submittedOn ?? null,
  };
}
