import { isStatus, type Dossier } from '../shared/dossier.js';

/** Aucun dossier de ce numéro (404 de l'API interne). */
export class NotFoundError extends Error {}
/** Verrou du statut ou remise refusée (409 de l'API interne). */
export class ConflictError extends Error {}
/** L'API interne est injoignable ou répond de travers. */
export class UpstreamError extends Error {}

export interface SearchCriteria {
  number?: string;
  applicant?: string;
  status?: string;
  /** aaaa-mm-jj */
  filedFrom?: string;
  /** aaaa-mm-jj */
  filedTo?: string;
}

/**
 * Numéro utilisable dans un chemin de l'API interne. Un numéro d'une autre
 * forme ne peut pas être un dossier : inutile de le transmettre, et on évite
 * ainsi toute manipulation du chemin (`..`, `/`, `%2f`).
 */
const SAFE_NUMBER = /^[A-Za-z0-9_-]{1,40}$/;

export function isSafeNumber(number: string): boolean {
  return SAFE_NUMBER.test(number);
}

function parseDossier(value: unknown): Dossier {
  const record = (typeof value === 'object' && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const { number, applicant, subject, status, filedOn, submittedOn } = record;
  if (
    typeof number !== 'string' ||
    typeof applicant !== 'string' ||
    typeof subject !== 'string' ||
    !isStatus(status) ||
    typeof filedOn !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(filedOn) ||
    !(submittedOn === null || submittedOn === undefined || typeof submittedOn === 'string') ||
    (typeof submittedOn === 'string' && !/^\d{4}-\d{2}-\d{2}$/.test(submittedOn))
  ) {
    throw new UpstreamError('Dossier mal formé dans la réponse de l\'API interne');
  }
  return { number, applicant, subject, status, filedOn, submittedOn: submittedOn ?? null };
}

/** Client de l'API interne JSON de l'application actuelle. */
export class LegacyClient {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = 10_000,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async search(criteria: SearchCriteria): Promise<Dossier[]> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(criteria)) {
      if (value !== undefined && value !== '') {
        query.set(key, value);
      }
    }
    const suffix = query.size > 0 ? `?${query.toString()}` : '';
    const body = await this.request('GET', `/dossiers${suffix}`);
    const list = (body as { dossiers?: unknown } | null)?.dossiers;
    if (!Array.isArray(list)) {
      throw new UpstreamError("Réponse de recherche mal formée de l'API interne");
    }
    return list.map(parseDossier);
  }

  async read(number: string): Promise<Dossier> {
    return parseDossier(await this.request('GET', this.dossierPath(number)));
  }

  async update(number: string, applicant: string, subject: string): Promise<Dossier> {
    return parseDossier(
      await this.request('PUT', this.dossierPath(number), { applicant, subject }),
    );
  }

  async submit(number: string): Promise<Dossier> {
    return parseDossier(await this.request('POST', `${this.dossierPath(number)}/remise`));
  }

  private dossierPath(number: string): string {
    if (!isSafeNumber(number)) {
      throw new NotFoundError(`Unknown dossier ${number}`);
    }
    return `/dossiers/${encodeURIComponent(number)}`;
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/api${path}`, {
        method,
        headers: {
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json; charset=UTF-8' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new UpstreamError(`API interne injoignable : ${(error as Error).message}`);
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const message =
      typeof (payload as { error?: unknown } | null)?.error === 'string'
        ? (payload as { error: string }).error
        : `HTTP ${response.status}`;

    if (response.status === 404) {
      throw new NotFoundError(message);
    }
    if (response.status === 409) {
      throw new ConflictError(message);
    }
    if (!response.ok || payload === null) {
      throw new UpstreamError(`API interne : ${method} ${path} -> ${response.status}`);
    }
    return payload;
  }
}
