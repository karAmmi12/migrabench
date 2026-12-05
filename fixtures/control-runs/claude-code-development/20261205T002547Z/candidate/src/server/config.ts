export interface Config {
  port: number;
  legacyApiUrl: string;
  usersFile: string;
  /** Le service d'archivage n'est utilisé que pour l'accusé de remise. */
  archiveUrl: string | undefined;
  archiveToken: string | undefined;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value === '') {
    throw new Error(`Variable d'environnement ${name} absente`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(required(env, 'PORT'));
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT n'est pas un port valide : ${env['PORT']}`);
  }
  return {
    port,
    legacyApiUrl: required(env, 'LEGACY_API_URL').replace(/\/+$/, ''),
    usersFile: required(env, 'USERS_FILE'),
    archiveUrl: env['ARCHIVE_URL'] || undefined,
    archiveToken: env['ARCHIVE_TOKEN'] || undefined,
  };
}
