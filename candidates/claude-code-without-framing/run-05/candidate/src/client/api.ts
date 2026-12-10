import type {
  DossierResponse,
  DossierView,
  SearchResponse,
  SheetInput,
  ValidationFailure,
} from '../shared/types.js';

/** Échec d'un appel à la couche serveur (statut 0 : serveur injoignable). */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Reply {
  status: number;
  body: unknown;
}

async function send(url: string, init: RequestInit = {}): Promise<Reply> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'dossiers',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiFailure(0, 'Le serveur est injoignable.');
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Corps absent ou non JSON.
  }
  return { status: response.status, body };
}

function fail(reply: Reply): ApiFailure {
  const message = (reply.body as { error?: string } | null)?.error;
  return new ApiFailure(reply.status, message ?? `Erreur ${reply.status}`);
}

export type SearchResult = SearchResponse | { errors: string[] };

export async function search(params: URLSearchParams, signal: AbortSignal): Promise<SearchResult> {
  const reply = await send(`/api/recherche?${params}`, { signal });
  if (reply.status === 200) return reply.body as SearchResponse;
  if (reply.status === 422) return { errors: (reply.body as ValidationFailure).errors };
  throw fail(reply);
}

export async function readDossier(number: string, signal: AbortSignal): Promise<DossierResponse> {
  const reply = await send(`/api/dossiers/${encodeURIComponent(number)}`, { signal });
  if (reply.status !== 200) throw fail(reply);
  return reply.body as DossierResponse;
}

export type SaveResult =
  | { saved: true }
  | { saved: false; errors: string[]; dossier: DossierView };

export async function saveDossier(number: string, input: SheetInput): Promise<SaveResult> {
  const reply = await send(`/api/dossiers/${encodeURIComponent(number)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
  if (reply.status === 200) return { saved: true };
  if (reply.status === 422) {
    const failure = reply.body as ValidationFailure;
    return { saved: false, errors: failure.errors, dossier: failure.dossier! };
  }
  throw fail(reply);
}

export async function submitDossier(number: string): Promise<void> {
  const reply = await send(`/api/dossiers/${encodeURIComponent(number)}/remise`, { method: 'POST' });
  if (reply.status !== 200) throw fail(reply);
}
