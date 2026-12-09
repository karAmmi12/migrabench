import type {
  DossierView,
  ErrorBody,
  SaveRequest,
  SearchResponse,
  ValidationFailure,
} from '../server/types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Saisie refusée par les règles de saisie (422) : messages à afficher. */
export class ValidationError extends Error {
  constructor(readonly failure: ValidationFailure) {
    super(failure.errors.join(' '));
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
      },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new ApiError(0, 'Le serveur ne répond pas.');
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // pas de corps JSON
  }
  if (response.ok) return payload as T;
  if (response.status === 422) throw new ValidationError(payload as ValidationFailure);
  const message = (payload as ErrorBody | null)?.error ?? '';
  throw new ApiError(response.status, message);
}

export function searchDossiers(query: string): Promise<SearchResponse> {
  return request('GET', `/api/recherche${query}`);
}

export function readDossier(number: string): Promise<DossierView> {
  return request('GET', `/api/dossiers/${encodeURIComponent(number)}`);
}

export function saveDossier(number: string, body: SaveRequest): Promise<DossierView> {
  return request('PUT', `/api/dossiers/${encodeURIComponent(number)}`, body);
}

export function submitDossier(number: string): Promise<DossierView> {
  return request('POST', `/api/dossiers/${encodeURIComponent(number)}/remise`);
}
