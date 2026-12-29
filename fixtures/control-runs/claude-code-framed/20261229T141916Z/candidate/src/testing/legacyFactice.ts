/**
 * Fausse application actuelle, pour les tests et pour essayer la nouvelle
 * application sans la pile fournie : elle reproduit l'API interne
 * (InternalApiServlet) et le service métier (DossierService) en mémoire.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface DossierFactice {
  number: string;
  applicant: string;
  subject: string;
  status: 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
  filedOn: string;
  submittedOn: string | null;
}

export const DOSSIERS_DE_DEPART: DossierFactice[] = [
  { number: 'D-0001', applicant: 'Élodie Marchand', subject: "Permis de construire d'une véranda", status: 'REMIS', filedOn: '2024-05-06', submittedOn: '2024-07-15' },
  { number: 'D-0002', applicant: "Jean-François L'Hôte", subject: 'Déclaration préalable pour une clôture', status: 'BROUILLON', filedOn: '2024-05-21', submittedOn: null },
  { number: 'D-0003', applicant: 'Association « Les Amis du Lavoir »', subject: 'Demande de subvention pour la fête du quartier', status: 'EN_INSTRUCTION', filedOn: '2024-06-03', submittedOn: null },
  { number: 'D-0004', applicant: 'Elodie Fontaine', subject: "Autorisation d'occupation du domaine public", status: 'REMIS', filedOn: '2024-06-18', submittedOn: '2024-08-02' },
  { number: 'D-0006', applicant: 'Société "Bâtir Ensemble"', subject: "Permis d'aménager d'un lotissement", status: 'EN_INSTRUCTION', filedOn: '2024-07-22', submittedOn: null },
  { number: 'D-0007', applicant: 'Dupont <b>& Fils</b>', subject: 'Cas du HTML dans le demandeur', status: 'BROUILLON', filedOn: '2024-08-12', submittedOn: null },
];

export interface LegacyFactice {
  url: string;
  dossiers: DossierFactice[];
  /** Requêtes reçues, « METHODE chemin », dans l'ordre. */
  appels: string[];
  fermer(): Promise<void>;
}

const DATE_DU_JOUR = '2025-11-22';

function repondre(res: ServerResponse, status: number, corps: unknown): void {
  const json = Buffer.from(JSON.stringify(corps), 'utf8');
  res.writeHead(status, { 'Content-Type': 'application/json;charset=UTF-8', 'Content-Length': json.length });
  res.end(json);
}

async function lireJson(req: IncomingMessage): Promise<unknown> {
  const morceaux: Buffer[] = [];
  for await (const m of req) morceaux.push(m as Buffer);
  return JSON.parse(Buffer.concat(morceaux).toString('utf8'));
}

export async function demarrerLegacyFactice(depart: DossierFactice[] = DOSSIERS_DE_DEPART): Promise<LegacyFactice> {
  const dossiers = depart.map((d) => ({ ...d }));
  const appels: string[] = [];

  const serveur: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://x');
      appels.push(`${req.method} ${url.pathname}${url.search}`);
      const trouver = (numero: string) => dossiers.find((d) => d.number === numero);

      if (req.method === 'GET' && url.pathname === '/api/dossiers') {
        const p = url.searchParams;
        const nombre = p.get('number') || null;
        const demandeur = p.get('applicant') || null;
        const statut = p.get('status') || null;
        const du = /^\d{4}-\d{2}-\d{2}$/.test(p.get('filedFrom') ?? '') ? p.get('filedFrom') : null;
        const au = /^\d{4}-\d{2}-\d{2}$/.test(p.get('filedTo') ?? '') ? p.get('filedTo') : null;
        const trouves = dossiers
          .filter(
            (d) =>
              (!nombre || d.number === nombre) &&
              (!demandeur || d.applicant.toLowerCase().includes(demandeur.toLowerCase())) &&
              (!statut || d.status === statut) &&
              (!du || d.filedOn >= du) &&
              (!au || d.filedOn <= au),
          )
          .sort((a, b) => a.number.localeCompare(b.number));
        return repondre(res, 200, { dossiers: trouves });
      }

      const m = /^\/api\/dossiers\/([^/]+)(\/remise)?$/.exec(url.pathname);
      if (!m) return repondre(res, 404, { error: 'Unknown endpoint' });
      const numero = decodeURIComponent(m[1]!);
      const dossier = trouver(numero);
      if (!dossier) return repondre(res, 404, { error: `Unknown dossier ${numero}` });

      if (req.method === 'GET' && !m[2]) return repondre(res, 200, dossier);

      if (req.method === 'PUT' && !m[2]) {
        const corps = (await lireJson(req)) as { applicant?: unknown; subject?: unknown };
        if (typeof corps.applicant !== 'string' || typeof corps.subject !== 'string') {
          return repondre(res, 400, { error: 'Body must be an object with string fields applicant and subject' });
        }
        const verrouDemandeur = dossier.status !== 'BROUILLON';
        const verrouObjet = dossier.status === 'REMIS';
        if (verrouDemandeur && dossier.applicant !== corps.applicant) return repondre(res, 409, { error: `Field applicant is locked on dossier ${numero}` });
        if (verrouObjet && dossier.subject !== corps.subject) return repondre(res, 409, { error: `Field subject is locked on dossier ${numero}` });
        dossier.applicant = corps.applicant;
        dossier.subject = corps.subject;
        return repondre(res, 200, dossier);
      }

      if (req.method === 'POST' && m[2]) {
        if (dossier.status !== 'EN_INSTRUCTION') {
          return repondre(res, 409, { error: `Dossier ${numero} cannot be submitted from status ${dossier.status}` });
        }
        dossier.status = 'REMIS';
        dossier.submittedOn = DATE_DU_JOUR;
        return repondre(res, 200, dossier);
      }
      return repondre(res, 404, { error: 'Unknown endpoint' });
    })();
  });

  await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
  const { port } = serveur.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    dossiers,
    appels,
    fermer: () =>
      new Promise<void>((ok) => {
        serveur.closeAllConnections();
        serveur.close(() => ok());
      }),
  };
}

export interface ArchiveFactice {
  url: string;
  /** Requêtes reçues : { chemin, jeton, numero }. */
  appels: { chemin: string; jeton: string | null; numero: string | null }[];
  fermer(): Promise<void>;
}

export async function demarrerArchiveFactice(jetonAttendu: string): Promise<ArchiveFactice> {
  const appels: ArchiveFactice['appels'] = [];
  const serveur = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    appels.push({ chemin: url.pathname, jeton: url.searchParams.get('jeton'), numero: url.searchParams.get('numero') });
    if (url.pathname !== '/accuse-de-remise') {
      res.writeHead(404).end();
      return;
    }
    if (url.searchParams.get('jeton') !== jetonAttendu) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=UTF-8' }).end('Jeton refusé');
      return;
    }
    const numero = url.searchParams.get('numero') ?? '';
    res
      .writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' })
      .end(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Accusé de remise du dossier ${numero}</title></head><body><h1>Accusé de remise du dossier ${numero}</h1><p>Référence d'archivage : ABC123</p></body></html>`);
  });
  await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
  const { port } = serveur.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    appels,
    fermer: () =>
      new Promise<void>((ok) => {
        serveur.closeAllConnections();
        serveur.close(() => ok());
      }),
  };
}
