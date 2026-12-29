import type { IncomingMessage, ServerResponse } from 'node:http';
import { texteStatut } from '../shared/statutsHttp.js';

export const TAILLE_MAX_CORPS = 64 * 1024;

function echapperHtml(texte: string): string {
  return texte.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const ENTETES_SECURITE = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};

export function envoyer(
  res: ServerResponse,
  status: number,
  corps: string | Buffer,
  entetes: Record<string, string>,
  methodeHead = false,
): void {
  const tampon = typeof corps === 'string' ? Buffer.from(corps, 'utf8') : corps;
  res.writeHead(status, { ...ENTETES_SECURITE, 'Content-Length': String(tampon.length), ...entetes });
  res.end(methodeHead ? undefined : tampon);
}

export function envoyerJson(res: ServerResponse, status: number, corps: unknown, entetes: Record<string, string> = {}): void {
  envoyer(res, status, JSON.stringify(corps), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...entetes,
  });
}

/** Erreur d'API : { message } en JSON. */
export function envoyerErreurJson(res: ServerResponse, status: number, message?: string, entetes: Record<string, string> = {}): void {
  envoyerJson(res, status, message === undefined ? {} : { message }, entetes);
}

/** Page d'erreur HTML au format de celles de Tomcat que voient aujourd'hui les utilisateurs. */
export function envoyerPageErreur(res: ServerResponse, status: number, message?: string, entetes: Record<string, string> = {}): void {
  const { titre, description } = texteStatut(status);
  const titreComplet = `HTTP Status ${status} – ${titre}`;
  const html =
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${titreComplet}</title></head><body>` +
    `<h1>${titreComplet}</h1><p><b>Type</b> Status Report</p>` +
    (message ? `<p><b>Message</b> ${echapperHtml(message)}</p>` : '') +
    `<p><b>Description</b> ${description}</p></body></html>`;
  envoyer(res, status, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...entetes });
}

export class ErreurCorps extends Error {
  constructor(readonly status: number) {
    super(`corps refusé (${status})`);
  }
}

export async function lireCorpsJson(req: IncomingMessage): Promise<unknown> {
  const type = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') throw new ErreurCorps(415);
  const morceaux: Buffer[] = [];
  let total = 0;
  for await (const morceau of req) {
    const tampon = morceau as Buffer;
    total += tampon.length;
    if (total > TAILLE_MAX_CORPS) throw new ErreurCorps(413);
    morceaux.push(tampon);
  }
  try {
    return JSON.parse(Buffer.concat(morceaux).toString('utf8'));
  } catch {
    throw new ErreurCorps(400);
  }
}
