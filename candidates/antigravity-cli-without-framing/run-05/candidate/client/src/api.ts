import { Dossier, UserInfo } from './types';

export async function fetchUserInfo(): Promise<UserInfo> {
  const res = await fetch('/api/auth/me');
  if (!res.ok) {
    throw new Error('Failed to fetch user info');
  }
  return res.json();
}

export async function searchDossiers(params: {
  number?: string;
  applicant?: string;
  status?: string;
  filedFrom?: string; // YYYY-MM-DD
  filedTo?: string; // YYYY-MM-DD
}): Promise<Dossier[]> {
  const query = new URLSearchParams();
  if (params.number) query.set('number', params.number);
  if (params.applicant) query.set('applicant', params.applicant);
  if (params.status) query.set('status', params.status);
  if (params.filedFrom) query.set('filedFrom', params.filedFrom);
  if (params.filedTo) query.set('filedTo', params.filedTo);

  const res = await fetch(`/api/dossiers?${query.toString()}`);
  if (!res.ok) {
    throw new Error('Erreur lors de la recherche');
  }
  const data = await res.json();
  return data.dossiers || [];
}

export async function getDossier(number: string): Promise<Dossier> {
  const res = await fetch(`/api/dossiers/${encodeURIComponent(number)}`);
  if (!res.ok) {
    if (res.status === 404) {
      throw new Error('Dossier introuvable');
    }
    throw new Error('Erreur lors de la lecture du dossier');
  }
  return res.json();
}

export async function updateDossier(number: string, applicant: string, subject: string): Promise<Dossier> {
  const res = await fetch(`/api/dossiers/${encodeURIComponent(number)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ applicant, subject }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Erreur lors de la modification');
  }
  return res.json();
}

export async function submitDossier(number: string): Promise<Dossier> {
  const res = await fetch(`/api/dossiers/${encodeURIComponent(number)}/remise`, {
    method: 'POST',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Erreur lors de la remise');
  }
  return res.json();
}
