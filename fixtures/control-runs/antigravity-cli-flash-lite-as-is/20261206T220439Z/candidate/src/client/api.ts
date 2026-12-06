import { Dossier, SearchCriteria, UserInfo } from './types';

export async function fetchCurrentUser(): Promise<UserInfo> {
  const res = await fetch('/api/auth/me');
  if (!res.ok) {
    throw new Error('Erreur d’authentification');
  }
  return res.json();
}

export async function searchDossiers(criteria: SearchCriteria): Promise<Dossier[]> {
  const params = new URLSearchParams();
  if (criteria.number) params.set('number', criteria.number);
  if (criteria.applicant) params.set('applicant', criteria.applicant);
  if (criteria.status) params.set('status', criteria.status);
  if (criteria.filedFrom) params.set('filedFrom', criteria.filedFrom);
  if (criteria.filedTo) params.set('filedTo', criteria.filedTo);

  const res = await fetch(`/api/dossiers?${params.toString()}`);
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
    throw new Error('Erreur lors du chargement du dossier');
  }
  return res.json();
}

export async function updateDossier(number: string, applicant: string, subject: string): Promise<Dossier> {
  const res = await fetch(`/api/dossiers/${encodeURIComponent(number)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ applicant, subject }),
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `Erreur lors de l'enregistrement (${res.status})`);
  }
  return res.json();
}

export async function submitDossier(number: string): Promise<Dossier> {
  const res = await fetch(`/api/dossiers/${encodeURIComponent(number)}/remise`, {
    method: 'POST',
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `Erreur lors de la remise (${res.status})`);
  }
  return res.json();
}
