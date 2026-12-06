/** Client de l'API JSON interne de l'application actuelle (/api). */
import type { StatusName } from '../shared/types.js';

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

export interface LegacyCriteria {
  number?: string;
  applicant?: string;
  status?: string;
  /** aaaa-mm-jj */
  filedFrom?: string;
  /** aaaa-mm-jj */
  filedTo?: string;
}

export class UnknownDossierError extends Error {}
/** 409 : champ verrouillé ou remise refusée. */
export class ConflictError extends Error {}
/** Toute autre réponse inattendue, ou service injoignable. */
export class UpstreamError extends Error {}

const STATUSES: readonly string[] = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'];

function isDossier(value: unknown): value is LegacyDossier {
  if (value === null || typeof value !== 'object') return false;
  const d = value as Record<string, unknown>;
  return (
    typeof d.number === 'string' &&
    typeof d.applicant === 'string' &&
    typeof d.subject === 'string' &&
    typeof d.status === 'string' &&
    STATUSES.includes(d.status) &&
    typeof d.filedOn === 'string' &&
    (d.submittedOn === null || d.submittedOn === undefined || typeof d.submittedOn === 'string')
  );
}

export class LegacyClient {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = 10_000,
  ) {}

  async search(criteria: LegacyCriteria): Promise<LegacyDossier[]> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(criteria)) {
      if (value !== undefined && value !== '') query.set(key, value);
    }
    const qs = query.toString();
    const body = await this.call('GET', `/api/dossiers${qs ? `?${qs}` : ''}`);
    const list = (body as { dossiers?: unknown } | null)?.dossiers;
    if (!Array.isArray(list) || !list.every(isDossier)) {
      throw new UpstreamError('Réponse de recherche inattendue');
    }
    return list.map(normalize);
  }

  async read(number: string): Promise<LegacyDossier> {
    return this.dossier('GET', number);
  }

  async update(number: string, applicant: string, subject: string): Promise<LegacyDossier> {
    return this.dossier('PUT', number, { applicant, subject });
  }

  async submit(number: string): Promise<LegacyDossier> {
    return this.dossier('POST', number, undefined, '/remise');
  }

  private async dossier(method: string, number: string, body?: unknown, suffix = ''): Promise<LegacyDossier> {
    const json = await this.call(method, `/api/dossiers/${encodeURIComponent(number)}${suffix}`, body);
    if (!isDossier(json)) throw new UpstreamError('Réponse de dossier inattendue');
    return normalize(json);
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(this.baseUrl + path, {
        method,
        headers: {
          accept: 'application/json',
          ...(body !== undefined ? { 'content-type': 'application/json; charset=UTF-8' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new UpstreamError('API interne injoignable', { cause });
    }
    const text = await response.text().catch(() => '');
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (response.status === 404) throw new UnknownDossierError(messageOf(json) ?? 'Unknown dossier');
    if (response.status === 409) throw new ConflictError(messageOf(json) ?? 'Conflict');
    if (!response.ok) throw new UpstreamError(`API interne : HTTP ${response.status}`);
    return json;
  }
}

function messageOf(json: unknown): string | null {
  const error = (json as { error?: unknown } | null)?.error;
  return typeof error === 'string' ? error : null;
}

function normalize(d: LegacyDossier): LegacyDossier {
  return { ...d, submittedOn: d.submittedOn ?? null };
}
