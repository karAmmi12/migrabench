import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ROLES, type Role } from '../shared/dossier.js';

export interface User {
  username: string;
  role: string;
}

interface Entry {
  username: string;
  passwordDigest: Buffer;
  role: string;
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Utilisateurs du fichier `USERS_FILE` (lecture seule), pour l'authentification
 * HTTP BASIC.
 */
export class UserStore {
  private readonly entries = new Map<string, Entry>();
  private readonly unknownUser = digest('unknown-user');

  constructor(users: unknown) {
    if (!Array.isArray(users)) {
      throw new Error('Le fichier des utilisateurs doit contenir un tableau JSON.');
    }
    for (const item of users) {
      const record = (typeof item === 'object' && item !== null ? item : {}) as Record<
        string,
        unknown
      >;
      const { username, password, role } = record;
      if (typeof username !== 'string' || typeof password !== 'string' || typeof role !== 'string') {
        throw new Error('Chaque utilisateur doit avoir les chaînes username, password et role.');
      }
      if (!this.entries.has(username)) {
        this.entries.set(username, { username, passwordDigest: digest(password), role });
      }
    }
  }

  static fromFile(path: string): UserStore {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      throw new Error(
        `Impossible de lire le fichier des utilisateurs ${path} : ${(error as Error).message}`,
      );
    }
    return new UserStore(parsed);
  }

  /** L'utilisateur si le couple est le bon, sinon null. Comparaison à temps constant. */
  authenticate(username: string, password: string): User | null {
    const entry = this.entries.get(username);
    const expected = entry ? entry.passwordDigest : this.unknownUser;
    const same = timingSafeEqual(expected, digest(password));
    return entry && same ? { username: entry.username, role: entry.role } : null;
  }
}

export function isKnownRole(role: string): role is Role {
  return (ROLES as readonly string[]).includes(role);
}

/** Identifiants d'un en-tête `Authorization: Basic …`, ou null. */
export function parseBasicAuthorization(
  header: string | undefined,
): { username: string; password: string } | null {
  if (!header) {
    return null;
  }
  const match = /^Basic +([A-Za-z0-9+/=_-]+) *$/i.exec(header);
  if (!match || !match[1]) {
    return null;
  }
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator < 0) {
    return null;
  }
  return { username: decoded.slice(0, separator), password: decoded.slice(separator + 1) };
}
