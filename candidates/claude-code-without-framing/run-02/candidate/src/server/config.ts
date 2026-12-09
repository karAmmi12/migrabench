import { readFileSync } from 'node:fs';

export type Role = 'agent' | 'instructeur';

export const ROLES: readonly string[] = ['agent', 'instructeur'];

export interface User {
  username: string;
  password: string;
  /** Rôle du fichier tel quel : un rôle inconnu est identifié mais n'a accès à rien (403). */
  role: string;
}

export interface Config {
  port: number;
  /** Adresse de l'application actuelle, sans /api ni barre finale. */
  legacyApiUrl: string;
  /** Service d'archivage ; absent, l'accusé de remise est indisponible. */
  archiveUrl: string | null;
  archiveToken: string | null;
  users: User[];
}

export class ConfigError extends Error {}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value.trim() === '') {
    throw new ConfigError(`La variable d'environnement ${name} est obligatoire.`);
  }
  return value;
}

function stripTrailingSlashes(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function parseUsers(text: string, source: string): User[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`${source} n'est pas du JSON valide : ${(error as Error).message}`);
  }
  if (!Array.isArray(data)) {
    throw new ConfigError(`${source} doit contenir un tableau d'utilisateurs.`);
  }
  const users: User[] = [];
  data.forEach((entry, index) => {
    const user = entry as Partial<Record<keyof User, unknown>> | null;
    if (
      !user ||
      typeof user.username !== 'string' ||
      user.username === '' ||
      typeof user.password !== 'string' ||
      typeof user.role !== 'string'
    ) {
      // Une entrée inutilisable ne doit pas empêcher les autres utilisateurs de se connecter.
      console.warn(`${source} : l'utilisateur n°${index + 1} est ignoré (username, password et role attendus).`);
      return;
    }
    users.push({ username: user.username, password: user.password, role: user.role });
  });
  return users;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? '8080');
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new ConfigError(`PORT n'est pas un numéro de port : ${env.PORT}`);
  }
  const usersFile = required(env, 'USERS_FILE');
  let usersText: string;
  try {
    usersText = readFileSync(usersFile, 'utf8');
  } catch (error) {
    throw new ConfigError(`USERS_FILE illisible (${usersFile}) : ${(error as Error).message}`);
  }
  return {
    port,
    legacyApiUrl: stripTrailingSlashes(required(env, 'LEGACY_API_URL')),
    archiveUrl: env.ARCHIVE_URL?.trim() ? stripTrailingSlashes(env.ARCHIVE_URL) : null,
    archiveToken: env.ARCHIVE_TOKEN ? env.ARCHIVE_TOKEN : null,
    users: parseUsers(usersText, 'USERS_FILE'),
  };
}
