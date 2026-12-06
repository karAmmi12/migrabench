import type { Dossier, ScreenData } from '../shared/dossier.js';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function send(url: string, init?: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
  let response: Response;
  try {
    response = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new ApiError(502, 'Le serveur ne répond pas');
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // corps absent : le statut suffit
  }
  return { status: response.status, body };
}

function failure(status: number, body: Record<string, unknown>): ApiError {
  return new ApiError(status, typeof body['error'] === 'string' ? body['error'] : '');
}

/** Adresse de données d'un écran, ou `null` pour l'écran de recherche vide. */
function dataUrl(location: URL): string | null {
  switch (location.pathname) {
    case '/rechercher.do':
      return `/ui/rechercher${location.search}`;
    case '/fiche.do':
      return `/ui/fiche${location.search}`;
    case '/remise.do':
      return `/ui/remise${location.search}`;
    default:
      return null;
  }
}

export async function loadScreen(location: URL): Promise<ScreenData> {
  const url = dataUrl(location);
  if (url === null) {
    return { kind: 'search', errors: [], results: null };
  }
  const { status, body } = await send(url);
  if (status !== 200) {
    throw failure(status, body);
  }
  return body as unknown as ScreenData;
}

const post = (url: string, payload: unknown): Promise<{ status: number; body: Record<string, unknown> }> =>
  send(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });

/** Enregistre la fiche. Une saisie refusée (422) revient avec ses messages et le dossier relu. */
export async function saveSheet(
  number: string,
  applicant: string,
  subject: string,
): Promise<{ errors: string[]; dossier: Dossier }> {
  const { status, body } = await post('/ui/enregistrer', { number, applicant, subject });
  if (status !== 200 && status !== 422) {
    throw failure(status, body);
  }
  return body as unknown as { errors: string[]; dossier: Dossier };
}

export async function submitDossier(number: string): Promise<Dossier> {
  const { status, body } = await post('/ui/remettre', { number });
  if (status !== 200) {
    throw failure(status, body);
  }
  return (body as unknown as { dossier: Dossier }).dossier;
}
