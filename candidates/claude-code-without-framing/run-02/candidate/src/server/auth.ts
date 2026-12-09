import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ROLES, type Role, type User } from './config.js';

export const REALM = 'dossiers';

export interface Identity {
  username: string;
  role: Role;
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/** Compare sans fuite de temps sur le contenu ni sur la longueur. */
function sameSecret(expected: string, given: string): boolean {
  return timingSafeEqual(digest(expected), digest(given));
}

function decodeCredentials(header: string | undefined): { username: string; password: string }[] {
  if (!header) {
    return [];
  }
  const match = /^basic +([A-Za-z0-9+/=_-]+) *$/i.exec(header);
  if (!match) {
    return [];
  }
  const raw = Buffer.from(match[1]!, 'base64');
  // Les navigateurs envoient de l'UTF-8 ; Tomcat lit ISO-8859-1 par défaut.
  const candidates = new Set([raw.toString('utf8'), raw.toString('latin1')]);
  const result: { username: string; password: string }[] = [];
  for (const text of candidates) {
    const colon = text.indexOf(':');
    if (colon > 0) {
      result.push({ username: text.slice(0, colon), password: text.slice(colon + 1) });
    }
  }
  return result;
}

export function authenticate(users: User[], header: string | undefined): Identity | null {
  for (const { username, password } of decodeCredentials(header)) {
    const user = users.find((candidate) => candidate.username === username);
    // Toujours comparer, pour ne pas révéler si l'identifiant existe.
    const ok = sameSecret(user?.password ?? '\u0000no-such-user', password);
    if (user && ok) {
      return { username: user.username, role: user.role as Role };
    }
  }
  return null;
}

/** Authentification HTTP BASIC, sans écran de connexion, sur toute la couche serveur. */
export function basicAuth(users: User[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const identity = authenticate(users, req.headers.authorization);
    if (!identity) {
      res
        .status(401)
        .set('WWW-Authenticate', `Basic realm="${REALM}", charset="UTF-8"`)
        .set('Cache-Control', 'no-store')
        .type('text/plain; charset=utf-8')
        .send('Authentification requise.');
      return;
    }
    // Identifié, mais ni agent ni instructeur : comme Tomcat, refusé.
    if (!ROLES.includes(identity.role)) {
      res.status(403).set('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send('Accès refusé.');
      return;
    }
    res.locals.identity = identity;
    next();
  };
}

export function identityOf(res: Response): Identity {
  return res.locals.identity as Identity;
}
