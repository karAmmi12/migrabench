import type { NextFunction, Request, Response } from 'express';
import type { Role } from '../shared/types.ts';
import { isRole, type UserStore } from './users.ts';

export const REALM = 'dossiers';

export interface Identity {
  username: string;
  role: Role;
}

declare module 'express-serve-static-core' {
  interface Request {
    identity?: Identity;
  }
}

function challenge(res: Response): void {
  res
    .status(401)
    .set('WWW-Authenticate', `Basic realm="${REALM}", charset="UTF-8"`)
    .set('Cache-Control', 'no-store')
    .type('text/plain; charset=utf-8')
    .send('Authentification requise');
}

function decodeCredentials(header: string | undefined): { username: string; password: string } | null {
  if (!header) return null;
  const match = /^Basic +([A-Za-z0-9+/=_-]+) *$/i.exec(header);
  if (!match?.[1]) return null;
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) return null;
  return { username: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

/**
 * Authentification HTTP BASIC sur toutes les adresses, sans écran de
 * connexion, comme la contrainte de sécurité du legacy. Un utilisateur dont
 * le rôle n'est ni `agent` ni `instructeur` reçoit 403.
 */
export function basicAuth(users: UserStore) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const credentials = decodeCredentials(req.header('authorization'));
    if (!credentials) return challenge(res);
    let user;
    try {
      user = await users.authenticate(credentials.username, credentials.password);
    } catch (error) {
      console.error('Utilisateurs illisibles :', error instanceof Error ? error.message : error);
      res.status(503).set('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send('Service indisponible');
      return;
    }
    if (!user) return challenge(res);
    if (!isRole(user.role)) {
      res.status(403).set('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send('Accès refusé');
      return;
    }
    req.identity = { username: user.username, role: user.role };
    next();
  };
}
