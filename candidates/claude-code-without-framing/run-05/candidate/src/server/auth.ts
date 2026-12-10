import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import type { NextFunction, Request, Response } from 'express';
import type { Role } from '../shared/types.js';

/** Même nom de domaine d'authentification que l'application actuelle. */
export const REALM = 'dossiers';

const ROLES: readonly string[] = ['agent', 'instructeur'];

interface User {
  username: string;
  password: string;
  role: string;
}

export interface Authenticated {
  username: string;
  role: Role;
}

function parseUsers(text: string): User[] {
  const data: unknown = JSON.parse(text);
  if (!Array.isArray(data)) throw new Error('USERS_FILE doit contenir un tableau JSON');
  return data.flatMap((entry: unknown) => {
    const u = entry as Partial<User> | null;
    if (u && typeof u.username === 'string' && typeof u.password === 'string' && typeof u.role === 'string') {
      return [{ username: u.username, password: u.password, role: u.role }];
    }
    return [];
  });
}

/** Utilisateurs de `USERS_FILE`, relus si le fichier change. */
export class UserStore {
  private users: User[];
  private mtimeMs: number;

  constructor(private readonly file: string) {
    this.users = parseUsers(readFileSync(file, 'utf8'));
    this.mtimeMs = statSync(file).mtimeMs;
  }

  private current(): User[] {
    try {
      const mtimeMs = statSync(this.file).mtimeMs;
      if (mtimeMs !== this.mtimeMs) {
        this.users = parseUsers(readFileSync(this.file, 'utf8'));
        this.mtimeMs = mtimeMs;
      }
    } catch {
      // Fichier momentanément illisible : on garde la dernière version valide.
    }
    return this.users;
  }

  find(username: string, password: string): User | undefined {
    const found = this.current().find((u) => u.username === username);
    // Comparaison faite même si l'utilisateur est inconnu, pour un temps constant.
    const ok = safeEqual(found?.password ?? '\u0000', password);
    return found && ok ? found : undefined;
  }
}

function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

function decodeBasic(header: string | undefined): [string, string][] {
  if (!header) return [];
  const m = /^Basic +([A-Za-z0-9+/=_-]+) *$/i.exec(header);
  if (!m) return [];
  const bytes = Buffer.from(m[1]!, 'base64');
  // Les navigateurs envoient de l'UTF-8 ; Tomcat lisait de l'ISO-8859-1.
  const candidates = new Set([bytes.toString('utf8'), bytes.toString('latin1')]);
  const pairs: [string, string][] = [];
  for (const text of candidates) {
    const i = text.indexOf(':');
    if (i > 0) pairs.push([text.slice(0, i), text.slice(i + 1)]);
  }
  return pairs;
}

/**
 * Authentification HTTP BASIC sur toute l'application, sans écran de
 * connexion. 401 sans identité valide, 403 si le rôle n'est ni `agent` ni
 * `instructeur`, comme la contrainte de sécurité de web.xml.
 */
export function basicAuth(store: UserStore) {
  return (req: Request, res: Response, next: NextFunction): void => {
    for (const [username, password] of decodeBasic(req.headers.authorization)) {
      const user = store.find(username, password);
      if (!user) continue;
      if (!ROLES.includes(user.role)) {
        res.status(403).type('text/plain').send('Accès refusé');
        return;
      }
      res.locals.user = { username: user.username, role: user.role as Role } satisfies Authenticated;
      next();
      return;
    }
    res.set('WWW-Authenticate', `Basic realm="${REALM}"`);
    res.status(401).type('text/plain').send('Authentification requise');
  };
}

export function userOf(res: Response): Authenticated {
  return res.locals.user as Authenticated;
}
