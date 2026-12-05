import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

export type Role = 'agent' | 'instructeur';

export interface User {
  username: string;
  role: string;
}

interface UserRecord {
  username: string;
  password: string;
  role: string;
}

const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();

/** Utilisateurs de USERS_FILE, lus une fois au démarrage. */
export class UserDirectory {
  private readonly users = new Map<string, UserRecord>();
  private readonly unknownPassword = digest('');

  constructor(records: UserRecord[]) {
    for (const record of records) {
      if (!this.users.has(record.username)) {
        this.users.set(record.username, record);
      }
    }
  }

  static fromFile(path: string): UserDirectory {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(parsed)) {
      throw new Error('USERS_FILE doit contenir un tableau JSON');
    }
    const records = parsed.map((entry: unknown, index) => {
      const e = entry as Partial<UserRecord> | null;
      if (!e || typeof e.username !== 'string' || typeof e.password !== 'string' || typeof e.role !== 'string') {
        throw new Error(`USERS_FILE : entrée ${index} invalide`);
      }
      return { username: e.username, password: e.password, role: e.role };
    });
    return new UserDirectory(records);
  }

  /** Identifiants corrects, ou `null`. La comparaison du mot de passe se fait en temps constant. */
  authenticate(username: string, password: string): User | null {
    const record = this.users.get(username);
    const expected = record ? digest(record.password) : this.unknownPassword;
    const matches = timingSafeEqual(expected, digest(password));
    return record && matches ? { username: record.username, role: record.role } : null;
  }
}

/**
 * Lit l'en-tête `Authorization: Basic …`. Les navigateurs envoient de l'UTF-8 ;
 * on essaie aussi l'ISO-8859-1, que Tomcat lit par défaut.
 */
export function basicCredentials(header: string | undefined): Array<{ username: string; password: string }> {
  const match = /^Basic +([A-Za-z0-9+/=_-]+)$/i.exec(header ?? '');
  if (!match?.[1]) {
    return [];
  }
  const raw = Buffer.from(match[1], 'base64');
  const candidates = [raw.toString('utf8'), raw.toString('latin1')];
  const result: Array<{ username: string; password: string }> = [];
  for (const text of new Set(candidates)) {
    const colon = text.indexOf(':');
    if (colon > 0) {
      result.push({ username: text.slice(0, colon), password: text.slice(colon + 1) });
    }
  }
  return result;
}

export function authenticateHeader(directory: UserDirectory, header: string | undefined): User | null {
  for (const { username, password } of basicCredentials(header)) {
    const user = directory.authenticate(username, password);
    if (user) {
      return user;
    }
  }
  return null;
}
