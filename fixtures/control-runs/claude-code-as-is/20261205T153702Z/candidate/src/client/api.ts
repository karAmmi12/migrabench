import type {
  DossierResponse,
  ErrorResponse,
  SaveResponse,
  SearchResponse,
} from '../shared/types';

export interface ApiResult<T> {
  status: number;
  data: T;
}

/** Le serveur ne répond pas (réseau coupé, arrêt…). */
export class Unavailable extends Error {}

async function send<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        accept: 'application/json',
        ...(method === 'GET' ? {} : { 'x-requested-with': 'dossiers-ui' }),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Unavailable('network');
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data: data as T };
}

const path = (number: string) => `/bff/dossiers/${encodeURIComponent(number)}`;

export const api = {
  search: (params: URLSearchParams, signal?: AbortSignal) =>
    send<SearchResponse | ErrorResponse>('GET', `/bff/recherche?${params.toString()}`, undefined, signal),
  read: (number: string, signal?: AbortSignal) =>
    send<DossierResponse | ErrorResponse>('GET', path(number), undefined, signal),
  save: (number: string, values: { applicant: string; subject: string }) =>
    send<SaveResponse | ErrorResponse>('PUT', path(number), values),
  submit: (number: string) => send<DossierResponse | ErrorResponse>('POST', `${path(number)}/remise`),
};
