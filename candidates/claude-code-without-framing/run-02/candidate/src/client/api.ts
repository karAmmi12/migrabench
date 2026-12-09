import type {
  DossierView,
  SearchQuery,
  SearchResponse,
  SheetInput,
  ValidationFailure,
} from '../shared/types';

/** Réponse d'erreur à afficher telle quelle (404, 409, panne…). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Saisie refusée par les règles de validation. */
export class ValidationError extends Error {
  constructor(readonly failure: ValidationFailure) {
    super('Saisie refusée');
  }
}

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'dossiers',
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
    });
  } catch {
    throw new ApiError(0, 'Le serveur est injoignable.');
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // corps absent ou non JSON
  }
  if (response.ok) {
    return body as T;
  }
  if (response.status === 422 && body && Array.isArray((body as ValidationFailure).errors)) {
    throw new ValidationError(body as ValidationFailure);
  }
  const message = (body as { error?: unknown } | null)?.error;
  throw new ApiError(response.status, typeof message === 'string' ? message : '');
}

export function searchQueryString(query: SearchQuery): string {
  // Le formulaire d'origine envoie ses cinq champs, vides compris.
  const params = new URLSearchParams();
  params.set('number', query.number);
  params.set('applicant', query.applicant);
  params.set('status', query.status);
  params.set('filedFrom', query.filedFrom);
  params.set('filedTo', query.filedTo);
  return params.toString();
}

export function search(query: SearchQuery): Promise<SearchResponse> {
  return call(`/api/recherche?${searchQueryString(query)}`);
}

export function readDossier(number: string): Promise<DossierView> {
  return call(`/api/dossiers/${encodeURIComponent(number)}`);
}

export function saveDossier(number: string, input: SheetInput): Promise<DossierView> {
  return call(`/api/dossiers/${encodeURIComponent(number)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function submitDossier(number: string): Promise<DossierView> {
  return call(`/api/dossiers/${encodeURIComponent(number)}/remise`, { method: 'POST' });
}
