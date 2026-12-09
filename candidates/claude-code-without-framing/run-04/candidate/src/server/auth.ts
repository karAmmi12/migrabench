import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ROLES, type UserDirectory } from './users.js';

export const REALM = 'dossiers';

export interface Principal {
  username: string;
  role: string;
}

const digest = (value: string) => createHash('sha256').update(value).digest();
const sameSecret = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** `user:password` : le mot de passe commence après le premier « : ». */
function candidates(header: string): Array<[string, string]> {
  const m = /^Basic +([A-Za-z0-9+/=_-]+) *$/i.exec(header);
  if (!m?.[1]) return [];
  const raw = Buffer.from(m[1], 'base64');
  const colon = raw.indexOf(0x3a);
  if (colon < 0) return [];
  const split = (enc: BufferEncoding): [string, string] => [
    raw.subarray(0, colon).toString(enc),
    raw.subarray(colon + 1).toString(enc),
  ];
  // Les navigateurs envoient de l'UTF-8 ; Tomcat lisait de l'ISO-8859-1.
  return [split('utf8'), split('latin1')];
}

export function authenticate(users: UserDirectory, header: string | undefined): Principal | null {
  if (!header) return null;
  for (const [username, password] of candidates(header)) {
    let matched: Principal | null = null;
    // Parcours complet pour ne pas révéler par le temps de réponse qu'un nom existe.
    for (const user of users.all()) {
      const ok = sameSecret(user.username, username) && sameSecret(user.password, password);
      if (ok && !matched) matched = { username: user.username, role: user.role };
    }
    if (matched) return matched;
  }
  return null;
}

/**
 * Authentification HTTP BASIC sur tout le site, sans écran de connexion :
 * 401 + défi sans identifiants valides, 403 si le rôle n'est ni `agent` ni
 * `instructeur` (comme le `security-constraint` du legacy).
 */
export function basicAuth(users: UserDirectory) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const principal = authenticate(users, req.headers.authorization);
    if (!principal) {
      res
        .status(401)
        .set('WWW-Authenticate', `Basic realm="${REALM}", charset="UTF-8"`)
        .set('Cache-Control', 'no-store')
        .type('text/plain; charset=utf-8')
        .send('Authentification requise.');
      return;
    }
    if (!(ROLES as readonly string[]).includes(principal.role)) {
      res.status(403).set('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send('Accès refusé.');
      return;
    }
    res.locals.principal = principal;
    next();
  };
}

export function principalOf(res: Response): Principal {
  return res.locals.principal as Principal;
}
