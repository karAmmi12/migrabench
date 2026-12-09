/**
 * Client de l'API JSON interne de l'application actuelle (`/api`). Cette API
 * n'authentifie personne et ne valide aucune saisie : ni les rôles ni les
 * règles de saisie ne sont donc de son ressort, mais de l'appelant.
 */
import type { StatusName } from './types.js';

export interface LegacyDossier {
  number: string;
  applicant: string;
  subject: string;
  status: StatusName;
  /** aaaa-mm-jj */
  filedOn: string;
  /** aaaa-mm-jj ou null */
  submittedOn: string | null;
}

export interface SearchCriteria {
  number?: string;
  applicant?: string;
  status?: string;
  /** aaaa-mm-jj */
  filedFrom?: string;
  filedTo?: string;
}

export class NotFoundError extends Error {}
/** Verrou de statut ou remise refusée : 409 de l'API, message conservé. */
export class ConflictError extends Error {}
export class UpstreamError extends Error {}

export class LegacyApi {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = 10_000,
  ) {}

  async search(criteria: SearchCriteria): Promise<LegacyDossier[]> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(criteria)) {
      if (value) query.set(key, value);
    }
    const qs = query.size > 0 ? `?${query.toString()}` : '';
    const body = (await this.call('GET', `/dossiers${qs}`)) as { dossiers?: unknown };
    if (!Array.isArray(body.dossiers)) throw new UpstreamError('Réponse inattendue de la recherche');
    return body.dossiers as LegacyDossier[];
  }

  async read(number: string): Promise<LegacyDossier> {
    return (await this.call('GET', this.dossierPath(number))) as LegacyDossier;
  }

  async update(number: string, applicant: string, subject: string): Promise<LegacyDossier> {
    return (await this.call('PUT', this.dossierPath(number), { applicant, subject })) as LegacyDossier;
  }

  async submit(number: string): Promise<LegacyDossier> {
    return (await this.call('POST', `${this.dossierPath(number)}/remise`)) as LegacyDossier;
  }

  private dossierPath(number: string): string {
    return `/dossiers/${encodeURIComponent(number)}`;
  }

  private async call(method: string, path: string, json?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api${path}`, {
        method,
        headers: json === undefined ? { Accept: 'application/json' } : {
          Accept: 'application/json',
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: json === undefined ? undefined : JSON.stringify(json),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error',
      });
    } catch (cause) {
      throw new UpstreamError('Le service des dossiers ne répond pas', { cause });
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      // corps absent ou non JSON : traité selon le statut ci-dessous
    }
    const message =
      payload && typeof payload === 'object' && typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `HTTP ${response.status}`;

    if (response.ok) {
      if (payload === null || typeof payload !== 'object') {
        throw new UpstreamError('Réponse inattendue du service des dossiers');
      }
      return payload;
    }
    if (response.status === 404) throw new NotFoundError(message);
    if (response.status === 409) throw new ConflictError(message);
    throw new UpstreamError(`Le service des dossiers a répondu ${response.status}`);
  }
}
