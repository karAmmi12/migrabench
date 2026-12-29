import type { ErreursFiche, ErreursRecherche, ReponseDossier, ReponseRecherche } from '../../shared/contrat.js';
import { ErreurHttp, type ResultatEnregistrement, type ResultatRecherche, type ServeurDossiers } from './serveur.js';

interface Reponse {
  status: number;
  json: unknown;
}

const EN_TETE_MODIFICATION = { 'X-Requested-With': 'dossiers' };

async function appeler(adresse: string, init: RequestInit = {}): Promise<Reponse> {
  let reponse: Response;
  try {
    reponse = await fetch(adresse, { credentials: 'same-origin', ...init });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ErreurHttp(503);
  }
  let json: unknown = null;
  try {
    json = await reponse.json();
  } catch {
    /* corps absent ou non JSON */
  }
  return { status: reponse.status, json };
}

function erreur({ status, json }: Reponse): ErreurHttp {
  const message = typeof json === 'object' && json !== null ? (json as { message?: unknown }).message : undefined;
  return new ErreurHttp(status, typeof message === 'string' ? message : undefined);
}

function estObjet(json: unknown): json is Record<string, unknown> {
  return typeof json === 'object' && json !== null;
}

function inattendu(): ErreurHttp {
  return new ErreurHttp(502);
}

export function creerServeurHttp(): ServeurDossiers {
  return {
    async rechercher(valeurs, signal) {
      const requete = new URLSearchParams({
        number: valeurs.number,
        applicant: valeurs.applicant,
        status: valeurs.status,
        filedFrom: valeurs.filedFrom,
        filedTo: valeurs.filedTo,
      });
      const reponse = await appeler(`/api/recherche?${requete}`, { signal: signal ?? null });
      if (reponse.status === 200 && estObjet(reponse.json) && Array.isArray(reponse.json.lignes)) {
        return { type: 'lignes', lignes: (reponse.json as unknown as ReponseRecherche).lignes } satisfies ResultatRecherche;
      }
      if (reponse.status === 422 && estObjet(reponse.json) && Array.isArray(reponse.json.erreurs)) {
        return { type: 'erreurs', erreurs: (reponse.json as unknown as ErreursRecherche).erreurs } satisfies ResultatRecherche;
      }
      throw reponse.status === 200 || reponse.status === 422 ? inattendu() : erreur(reponse);
    },

    async lireDossier(numero, signal) {
      const reponse = await appeler(`/api/dossiers/${encodeURIComponent(numero)}`, { signal: signal ?? null });
      if (reponse.status === 200 && estObjet(reponse.json) && estObjet(reponse.json.dossier) && typeof reponse.json.role === 'string') {
        return reponse.json as unknown as ReponseDossier;
      }
      throw reponse.status === 200 ? inattendu() : erreur(reponse);
    },

    async enregistrer(numero, valeurs) {
      const reponse = await appeler(`/api/dossiers/${encodeURIComponent(numero)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...EN_TETE_MODIFICATION },
        body: JSON.stringify({ applicant: valeurs.applicant, subject: valeurs.subject }),
      });
      if (reponse.status === 200) return { type: 'enregistre' } satisfies ResultatEnregistrement;
      if (reponse.status === 422 && estObjet(reponse.json) && Array.isArray(reponse.json.erreurs) && estObjet(reponse.json.dossier)) {
        const { erreurs, dossier } = reponse.json as unknown as ErreursFiche;
        return { type: 'erreurs', erreurs, dossier } satisfies ResultatEnregistrement;
      }
      throw reponse.status === 422 ? inattendu() : erreur(reponse);
    },

    async remettre(numero) {
      const reponse = await appeler(`/api/dossiers/${encodeURIComponent(numero)}/remise`, {
        method: 'POST',
        headers: EN_TETE_MODIFICATION,
      });
      if (reponse.status !== 200) throw erreur(reponse);
    },
  };
}
