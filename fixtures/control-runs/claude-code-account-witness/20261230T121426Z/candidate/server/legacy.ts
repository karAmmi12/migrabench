import type { Dossier, Status } from '../shared/types.ts';
import type { SearchCriteria } from '../shared/validation.ts';

/** L'API interne a répondu 404, 409 ou une erreur : le statut dit laquelle. */
export class LegacyRefusal extends Error {
  constructor(
    readonly status: 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

/** L'API interne est injoignable ou a répondu autre chose que prévu. */
export class UpstreamError extends Error {}

const STATUSES: readonly string[] = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'];
const TIMEOUT_MS = 10_000;

function toDossier(value: unknown): Dossier {
  if (typeof value === 'object' && value !== null) {
    const v = value as Record<string, unknown>;
    if (
      typeof v.number === 'string' &&
      typeof v.applicant === 'string' &&
      typeof v.subject === 'string' &&
      typeof v.status === 'string' &&
      STATUSES.includes(v.status) &&
      typeof v.filedOn === 'string' &&
      (v.submittedOn === null || v.submittedOn === undefined || typeof v.submittedOn === 'string')
    ) {
      return {
        number: v.number,
        applicant: v.applicant,
        subject: v.subject,
        status: v.status as Status,
        filedOn: v.filedOn,
        submittedOn: v.submittedOn ?? null,
      };
    }
  }
  throw new UpstreamError('Réponse inattendue de l’API interne');
}

/** Client de l'API interne du legacy (`/api`), sans authentification de l'appelant. */
export class LegacyClient {
  constructor(private readonly baseUrl: string | null) {}

  private async call(method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown }> {
    if (this.baseUrl === null) throw new UpstreamError('LEGACY_API_URL is not set');
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api${path}`, {
        method,
        headers: {
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json; charset=utf-8' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'error',
      });
    } catch (error) {
      throw new UpstreamError(`API interne injoignable : ${error instanceof Error ? error.message : String(error)}`);
    }
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    return { status: response.status, json };
  }

  private static refusal(status: number, json: unknown): LegacyRefusal | null {
    if (status !== 404 && status !== 409) return null;
    const message =
      typeof json === 'object' && json !== null && typeof (json as { error?: unknown }).error === 'string'
        ? (json as { error: string }).error
        : String(status);
    return new LegacyRefusal(status, message);
  }

  async search(criteria: SearchCriteria): Promise<Dossier[]> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(criteria)) {
      if (value !== undefined) params.set(key, value);
    }
    const query = params.toString();
    const { status, json } = await this.call('GET', `/dossiers${query ? `?${query}` : ''}`);
    const list = (json as { dossiers?: unknown } | null)?.dossiers;
    if (status !== 200 || !Array.isArray(list)) throw new UpstreamError(`API interne : réponse ${status}`);
    return list.map(toDossier);
  }

  async read(number: string): Promise<Dossier> {
    const { status, json } = await this.call('GET', `/dossiers/${encodeURIComponent(number)}`);
    if (status === 200) return toDossier(json);
    throw LegacyClient.refusal(status, json) ?? new UpstreamError(`API interne : réponse ${status}`);
  }

  async update(number: string, applicant: string, subject: string): Promise<Dossier> {
    const { status, json } = await this.call('PUT', `/dossiers/${encodeURIComponent(number)}`, {
      applicant,
      subject,
    });
    if (status === 200) return toDossier(json);
    throw LegacyClient.refusal(status, json) ?? new UpstreamError(`API interne : réponse ${status}`);
  }

  async submit(number: string): Promise<Dossier> {
    const { status, json } = await this.call('POST', `/dossiers/${encodeURIComponent(number)}/remise`);
    if (status === 200) return toDossier(json);
    throw LegacyClient.refusal(status, json) ?? new UpstreamError(`API interne : réponse ${status}`);
  }
}
