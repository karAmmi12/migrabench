import type { StatusName } from '../shared/types.js';

/** Dossier tel que l'API interne le renvoie (dates aaaa-mm-jj). */
export interface LegacyDossier {
  number: string;
  applicant: string;
  subject: string;
  status: StatusName;
  filedOn: string;
  submittedOn: string | null;
}

export interface LegacyCriteria {
  number?: string;
  applicant?: string;
  status?: string;
  filedFrom?: string;
  filedTo?: string;
}

/** Réponse d'erreur de l'API interne, ou panne pour le statut 502. */
export class LegacyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 10_000;

/** Client de l'API interne JSON de l'application actuelle (`/api`). */
export class LegacyClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async search(criteria: LegacyCriteria): Promise<LegacyDossier[]> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(criteria)) {
      if (value !== undefined && value !== '') query.set(key, value);
    }
    const qs = query.size > 0 ? `?${query}` : '';
    const body = await this.call('GET', `/dossiers${qs}`);
    return (body as { dossiers: LegacyDossier[] }).dossiers;
  }

  async read(number: string): Promise<LegacyDossier> {
    return (await this.call('GET', dossierPath(number))) as LegacyDossier;
  }

  async update(number: string, applicant: string, subject: string): Promise<LegacyDossier> {
    return (await this.call('PUT', dossierPath(number), { applicant, subject })) as LegacyDossier;
  }

  async submit(number: string): Promise<LegacyDossier> {
    return (await this.call('POST', `${dossierPath(number)}/remise`)) as LegacyDossier;
  }

  private async call(method: string, path: string, json?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/api${path}`, {
        method,
        headers: json === undefined ? undefined : { 'Content-Type': 'application/json; charset=UTF-8' },
        body: json === undefined ? undefined : JSON.stringify(json),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'error',
      });
    } catch (e) {
      throw new LegacyError(502, `API interne injoignable : ${(e as Error).message}`);
    }
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Corps absent ou non JSON : traité selon le statut.
    }
    if (response.ok && body !== null) return body;
    const message = (body as { error?: string } | null)?.error ?? `statut ${response.status}`;
    // 404 et 409 sont des réponses métier ; tout le reste est une panne.
    if (response.status === 404 || response.status === 409) {
      throw new LegacyError(response.status, message);
    }
    throw new LegacyError(502, `API interne : ${message}`);
  }
}

/**
 * Chemin d'un dossier. Un numéro qui ne peut pas être un segment de chemin
 * ne désigne aucun dossier : il est traité comme inconnu.
 */
function dossierPath(number: string): string {
  if (number === '' || number === '.' || number === '..' || /[/\\\u0000-\u001f]/.test(number)) {
    throw new LegacyError(404, `Unknown dossier ${number}`);
  }
  return `/dossiers/${encodeURIComponent(number)}`;
}
