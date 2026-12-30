import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import type { Role } from '../shared/types.ts';

export interface User {
  username: string;
  password: string;
  role: string;
}

export const ROLES: readonly Role[] = ['agent', 'instructeur'];

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/**
 * Utilisateurs de USERS_FILE (lecture seule). Le fichier est relu si sa date
 * de modification change, sans jamais être écrit.
 */
export class UserStore {
  private cache: { key: string; users: User[] } | null = null;

  constructor(private readonly path: string | null) {}

  async load(): Promise<User[]> {
    if (this.path === null) throw new Error('USERS_FILE is not set');
    const info = await stat(this.path);
    const key = `${info.mtimeMs}:${info.size}`;
    if (this.cache?.key === key) return this.cache.users;
    const raw: unknown = JSON.parse(await readFile(this.path, 'utf8'));
    if (!Array.isArray(raw)) throw new Error('USERS_FILE must contain a JSON array');
    const users: User[] = [];
    for (const entry of raw as unknown[]) {
      if (typeof entry !== 'object' || entry === null) continue;
      const { username, password, role } = entry as Record<string, unknown>;
      if (typeof username === 'string' && typeof password === 'string' && typeof role === 'string') {
        users.push({ username, password, role });
      }
    }
    this.cache = { key, users };
    return users;
  }

  /** L'utilisateur dont le nom et le mot de passe correspondent, sinon `null`. */
  async authenticate(username: string, password: string): Promise<User | null> {
    const users = await this.load();
    let found: User | null = null;
    for (const user of users) {
      // Pas de sortie anticipée : même travail quel que soit le résultat.
      if (user.username === username && same(user.password, password) && found === null) found = user;
    }
    if (found === null) same(password, password);
    return found;
  }
}

function same(a: string, b: string): boolean {
  const hash = (value: string) => createHash('sha256').update(value, 'utf8').digest();
  return timingSafeEqual(hash(a), hash(b));
}
