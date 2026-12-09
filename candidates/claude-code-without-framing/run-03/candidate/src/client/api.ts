import type { Dossier } from "./types";

export interface SearchParams {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

export type Outcome<T> =
  | { kind: "ok"; value: T }
  | { kind: "invalid"; errors: string[]; dossier?: Dossier }
  | { kind: "notFound" }
  | { kind: "refused" }
  | { kind: "forbidden" }
  | { kind: "unavailable" };

interface Body {
  dossiers?: Dossier[];
  dossier?: Dossier;
  role?: string;
  errors?: string[];
}

async function call(path: string, init?: RequestInit): Promise<{ status: number; body: Body }> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: "same-origin", ...init });
  } catch {
    return { status: 0, body: {} };
  }
  let body: Body = {};
  try {
    body = (await response.json()) as Body;
  } catch {
    body = {};
  }
  return { status: response.status, body };
}

function failure<T>(status: number, body: Body): Outcome<T> {
  if (status === 404) return { kind: "notFound" };
  if (status === 409) return { kind: "refused" };
  if (status === 403) return { kind: "forbidden" };
  if (status === 422 && Array.isArray(body.errors)) {
    return { kind: "invalid", errors: body.errors, ...(body.dossier ? { dossier: body.dossier } : {}) };
  }
  return { kind: "unavailable" };
}

export async function searchDossiers(params: SearchParams): Promise<Outcome<Dossier[]>> {
  const { status, body } = await call(`/api/dossiers?${new URLSearchParams({ ...params })}`);
  if (status === 200 && Array.isArray(body.dossiers)) return { kind: "ok", value: body.dossiers };
  return failure(status, body);
}

export interface DossierWithRole {
  dossier: Dossier;
  role: string;
}

function withRole(status: number, body: Body): Outcome<DossierWithRole> {
  if (status === 200 && body.dossier) {
    return { kind: "ok", value: { dossier: body.dossier, role: body.role ?? "" } };
  }
  return failure(status, body);
}

function path(number: string): string {
  return `/api/dossiers/${encodeURIComponent(number)}`;
}

export async function readDossier(number: string): Promise<Outcome<DossierWithRole>> {
  const { status, body } = await call(path(number));
  return withRole(status, body);
}

export async function saveDossier(
  number: string,
  applicant: string,
  subject: string,
): Promise<Outcome<DossierWithRole>> {
  const { status, body } = await call(path(number), {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ applicant, subject }),
  });
  return withRole(status, body);
}

export async function submitDossier(number: string): Promise<Outcome<DossierWithRole>> {
  const { status, body } = await call(`${path(number)}/remise`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  return withRole(status, body);
}
