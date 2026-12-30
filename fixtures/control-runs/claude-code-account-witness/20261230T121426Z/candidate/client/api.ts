import type {
  ApiError,
  Dossier,
  SearchInput,
  SearchResponse,
  Session,
  ValidationFailure,
} from '../shared/types.ts';

/** Le service ne répond pas ou répond autre chose que prévu. */
export class ServiceUnavailable extends Error {
  constructor(message = 'Le service est momentanément indisponible. Réessayez dans un instant.') {
    super(message);
  }
}

interface Reply {
  status: number;
  json: unknown;
}

async function call(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<Reply> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      signal,
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        'x-requested-with': 'dossiers',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ServiceUnavailable();
  }
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

function errorMessage(json: unknown, fallback: string): string {
  const message = (json as Partial<ApiError> | null)?.error;
  return typeof message === 'string' ? message : fallback;
}

export type SearchOutcome =
  | { kind: 'results'; dossiers: Dossier[] }
  | { kind: 'invalid'; errors: string[] };

export async function search(input: SearchInput, signal: AbortSignal): Promise<SearchOutcome> {
  const params = new URLSearchParams(input as unknown as Record<string, string>);
  const { status, json } = await call('GET', `/api/dossiers?${params}`, undefined, signal);
  if (status === 200) return { kind: 'results', dossiers: (json as SearchResponse).dossiers };
  if (status === 422) return { kind: 'invalid', errors: (json as ValidationFailure).errors };
  throw new ServiceUnavailable();
}

export type ReadOutcome = { kind: 'found'; dossier: Dossier } | { kind: 'missing' };

export async function readDossier(number: string, signal?: AbortSignal): Promise<ReadOutcome> {
  const { status, json } = await call('GET', `/api/dossiers/${encodeURIComponent(number)}`, undefined, signal);
  if (status === 200) return { kind: 'found', dossier: json as Dossier };
  if (status === 404) return { kind: 'missing' };
  throw new ServiceUnavailable();
}

export async function readSession(signal?: AbortSignal): Promise<Session> {
  const { status, json } = await call('GET', '/api/session', undefined, signal);
  if (status === 200) return json as Session;
  throw new ServiceUnavailable();
}

export type SaveOutcome =
  | { kind: 'saved'; dossier: Dossier }
  | { kind: 'invalid'; errors: string[]; dossier: Dossier | undefined }
  | { kind: 'refused'; message: string }
  | { kind: 'missing' };

export async function saveDossier(number: string, applicant: string, subject: string): Promise<SaveOutcome> {
  const { status, json } = await call('PUT', `/api/dossiers/${encodeURIComponent(number)}`, { applicant, subject });
  if (status === 200) return { kind: 'saved', dossier: json as Dossier };
  if (status === 422) {
    const failure = json as ValidationFailure;
    return { kind: 'invalid', errors: failure.errors, dossier: failure.dossier };
  }
  if (status === 404) return { kind: 'missing' };
  if (status === 409) return { kind: 'refused', message: errorMessage(json, 'Enregistrement refusé') };
  throw new ServiceUnavailable();
}

export type SubmitOutcome =
  | { kind: 'submitted'; dossier: Dossier }
  | { kind: 'refused'; message: string }
  | { kind: 'missing' };

export async function submitDossier(number: string): Promise<SubmitOutcome> {
  const { status, json } = await call('POST', `/api/dossiers/${encodeURIComponent(number)}/remise`);
  if (status === 200) return { kind: 'submitted', dossier: json as Dossier };
  if (status === 404) return { kind: 'missing' };
  if (status === 403 || status === 409) return { kind: 'refused', message: errorMessage(json, 'Remise refusée') };
  throw new ServiceUnavailable();
}
