/**
 * Authentification HTTP BASIC, comme le legacy (Tomcat) : les utilisateurs
 * viennent de USERS_FILE, tout le site est protégé, pas d'écran de connexion.
 * Un utilisateur dont le rôle n'est ni `agent` ni `instructeur` est refusé
 * (403), comme la contrainte de sécurité de web.xml.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

export type Role = 'agent' | 'instructeur';

export interface User {
  username: string;
  password: string;
  role: string;
}

export const REALM = 'dossiers';

const ALLOWED_ROLES: readonly string[] = ['agent', 'instructeur'];

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function parseUsers(json: string): User[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data)) {
    throw new Error('USERS_FILE doit contenir un tableau JSON.');
  }
  const users: User[] = [];
  for (const entry of data) {
    if (
      entry !== null &&
      typeof entry === 'object' &&
      typeof (entry as User).username === 'string' &&
      typeof (entry as User).password === 'string' &&
      typeof (entry as User).role === 'string'
    ) {
      const { username, password, role } = entry as User;
      users.push({ username, password, role });
    }
  }
  return users;
}

/** Utilisateurs du fichier, relus si le fichier change (il reste en lecture seule). */
export class UserDirectory {
  private users: User[];
  private stamp: string;

  constructor(private readonly file: string) {
    this.users = parseUsers(readFileSync(file, 'utf8'));
    this.stamp = UserDirectory.stampOf(file);
  }

  private static stampOf(file: string): string {
    const s = statSync(file);
    return `${s.mtimeMs}:${s.size}:${s.ino}`;
  }

  private refresh(): void {
    try {
      const stamp = UserDirectory.stampOf(this.file);
      if (stamp !== this.stamp) {
        this.users = parseUsers(readFileSync(this.file, 'utf8'));
        this.stamp = stamp;
      }
    } catch {
      // Fichier illisible ou invalide : on garde la liste précédente.
    }
  }

  find(username: string): User | undefined {
    this.refresh();
    return this.users.find((u) => u.username === username);
  }
}

export type AuthResult =
  | { kind: 'ok'; username: string; role: Role }
  | { kind: 'unauthenticated' }
  | { kind: 'forbidden' };

const DUMMY = sha256('no-such-user');

export function authenticate(directory: UserDirectory, header: string | undefined): AuthResult {
  if (!header) return { kind: 'unauthenticated' };
  const match = /^Basic +([A-Za-z0-9+/=_-]+) *$/i.exec(header);
  if (!match || !match[1]) return { kind: 'unauthenticated' };
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) return { kind: 'unauthenticated' };
  const username = decoded.slice(0, colon);
  const password = decoded.slice(colon + 1);

  const user = directory.find(username);
  const expected = user ? sha256(user.password) : DUMMY;
  const same = timingSafeEqual(expected, sha256(password));
  if (!user || !same) return { kind: 'unauthenticated' };
  if (!ALLOWED_ROLES.includes(user.role)) return { kind: 'forbidden' };
  return { kind: 'ok', username: user.username, role: user.role as Role };
}
