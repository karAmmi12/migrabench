/** Configuration lue dans l'environnement au démarrage. */
export interface Config {
  port: number;
  /** Adresse de l'application actuelle, sans `/api` ni `/` final. */
  legacyApiUrl: string;
  archiveUrl: string | null;
  archiveToken: string | null;
  usersFile: string;
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const legacyApiUrl = env.LEGACY_API_URL?.trim();
  const usersFile = env.USERS_FILE?.trim();
  const missing = [
    legacyApiUrl ? null : 'LEGACY_API_URL',
    usersFile ? null : 'USERS_FILE',
  ].filter(Boolean);
  if (missing.length > 0) {
    throw new Error(`Variable(s) d'environnement manquante(s) : ${missing.join(', ')}`);
  }

  const rawPort = env.PORT?.trim() || '3000';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT invalide : ${rawPort}`);
  }

  return {
    port,
    legacyApiUrl: legacyApiUrl!.replace(/\/+$/, ''),
    archiveUrl: env.ARCHIVE_URL?.trim().replace(/\/+$/, '') || null,
    archiveToken: env.ARCHIVE_TOKEN || null,
    usersFile: usersFile!,
  };
}
