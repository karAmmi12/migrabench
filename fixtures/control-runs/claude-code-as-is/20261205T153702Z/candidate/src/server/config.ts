export interface Config {
  port: number;
  /** Adresse de l'application actuelle, sans /api et sans « / » final. */
  legacyApiUrl: string;
  /** Service d'archivage : facultatif, seul l'accusé de remise en dépend. */
  archiveUrl: string | null;
  archiveToken: string | null;
  usersFile: string;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(`La variable d'environnement ${name} est obligatoire.`);
  }
  return value.trim();
}

function optional(env: NodeJS.ProcessEnv, name: string): string | null {
  const value = env[name];
  return value === undefined || value.trim() === '' ? null : value.trim();
}

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const rawPort = env.PORT?.trim();
  const port = rawPort ? Number(rawPort) : 3000;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT n'est pas un port valide : ${rawPort}`);
  }
  const archiveUrl = optional(env, 'ARCHIVE_URL');
  return {
    port,
    legacyApiUrl: stripTrailingSlashes(required(env, 'LEGACY_API_URL')),
    archiveUrl: archiveUrl === null ? null : stripTrailingSlashes(archiveUrl),
    archiveToken: optional(env, 'ARCHIVE_TOKEN'),
    usersFile: required(env, 'USERS_FILE'),
  };
}
