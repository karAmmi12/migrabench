import { Dossier, UserInfo, SearchCriteria } from './types';

export async function fetchCurrentUser(): Promise<UserInfo> {
  const res = await fetch('/api/me');
  if (!res.ok) {
    throw new Error('Failed to fetch current user');
  }
  return res.json();
}

export async function searchDossiers(criteria: SearchCriteria): Promise<Dossier[]> {
  const params = new URLSearchParams();
  if (criteria.number) params.append('number', criteria.number);
  if (criteria.applicant) params.append('applicant', criteria.applicant);
  if (criteria.status) params.append('status', criteria.status);
  if (criteria.filedFrom) params.append('filedFrom', criteria.filedFrom);
  if (criteria.filedTo) params.append('filedTo', criteria.filedTo);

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
      throw new Error('Dossier inconnu');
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
    const errorData = await res.json().catch(() => ({}));
    if (res.status === 409) {
      throw new Error(errorData.error || 'Champ verrouillé');
    }
    if (res.status === 404) {
      throw new Error('Dossier inconnu');
    }
    throw new Error(errorData.error || "Erreur lors de l'enregistrement");
  }
  return res.json();
}

export async function submitDossier(number: string): Promise<Dossier> {
  const res = await fetch(`/api/dossiers/${encodeURIComponent(number)}/remise`, {
    method: 'POST',
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    if (res.status === 409) {
      throw new Error(errorData.error || 'Remise refusée');
    }
    if (res.status === 404) {
      throw new Error('Dossier inconnu');
    }
    throw new Error(errorData.error || 'Erreur lors de la remise');
  }
  return res.json();
}
