import type {
  DossierResponse,
  ErrorResponse,
  SearchResponse,
  ValidationFailure,
} from '../shared/dossier.js';

/** Résultat d'un appel à la couche serveur. */
export type Outcome<T> =
  | { kind: 'ok'; body: T }
  | { kind: 'invalid'; body: ValidationFailure }
  | { kind: 'failed'; status: number; message: string };

const UNAVAILABLE = 'Le service des dossiers est momentanément indisponible.';

async function call<T>(
  method: string,
  url: string,
  options: { body?: unknown; signal?: AbortSignal } = {},
): Promise<Outcome<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(method === 'GET' ? {} : { 'X-Requested-With': 'fetch' }),
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      throw error;
    }
    return { kind: 'failed', status: 0, message: UNAVAILABLE };
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (response.ok && payload !== null) {
    return { kind: 'ok', body: payload as T };
  }
  if (response.status === 422 && payload !== null) {
    return { kind: 'invalid', body: payload as ValidationFailure };
  }
  const message = (payload as Partial<ErrorResponse> | null)?.error;
  return {
    kind: 'failed',
    status: response.status,
    message: typeof message === 'string' ? message : UNAVAILABLE,
  };
}

export function searchDossiers(query: URLSearchParams, signal: AbortSignal) {
  return call<SearchResponse>('GET', `/bff/recherche?${query.toString()}`, { signal });
}

function dossierUrl(number: string): string {
  return `/bff/dossiers/${encodeURIComponent(number)}`;
}

export function readDossier(number: string, signal: AbortSignal) {
  return call<DossierResponse>('GET', dossierUrl(number), { signal });
}

export function saveDossier(number: string, body: { applicant: string; subject: string }) {
  return call<DossierResponse>('PUT', dossierUrl(number), { body });
}

export function submitDossier(number: string) {
  return call<DossierResponse>('POST', `${dossierUrl(number)}/remise`);
}
