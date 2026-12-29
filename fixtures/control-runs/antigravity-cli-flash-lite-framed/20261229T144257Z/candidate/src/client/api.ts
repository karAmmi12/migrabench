import { Dossier, SearchCriteria, SearchResultRow } from '../shared/types';

export async function searchDossiers(criteria: SearchCriteria): Promise<SearchResultRow[]> {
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
  return data.dossiers;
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
    const data = await res.json().catch(() => ({ error: 'Erreur lors de la mise à jour' }));
    throw new Error(data.error || 'Erreur lors de la mise à jour');
  }
  return res.json();
}

export async function submitDossier(number: string): Promise<Dossier> {
  const res = await fetch(`/api/dossiers/${encodeURIComponent(number)}/remise`, {
    method: 'POST',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({ error: 'Erreur lors de la remise' }));
    throw new Error(data.error || 'Erreur lors de la remise');
  }
  return res.json();
}

export async function getCurrentUser(): Promise<{ username: string; role: 'agent' | 'instructeur' }> {
  const res = await fetch('/api/me');
  if (!res.ok) {
    throw new Error('Non authentifié');
  }
  return res.json();
}
