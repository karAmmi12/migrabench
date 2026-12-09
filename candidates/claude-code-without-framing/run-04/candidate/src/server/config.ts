export interface Config {
  port: number;
  /** Adresse de l'application actuelle, sans `/api` ni `/` final. */
  legacyApiUrl: string;
  /** Service d'archivage ; absent : l'accusé de remise est indisponible. */
  archiveUrl?: string;
  archiveToken?: string;
  usersFile: string;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Variable d'environnement ${name} manquante`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(required(env, 'PORT'));
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT invalide : ${env.PORT}`);
  }
  return {
    port,
    // Adresse « sans /api » ; on tolère quand même un /api final.
    legacyApiUrl: required(env, 'LEGACY_API_URL').replace(/\/+$/, '').replace(/\/api$/, ''),
    archiveUrl: env.ARCHIVE_URL ? env.ARCHIVE_URL.replace(/\/+$/, '') : undefined,
    archiveToken: env.ARCHIVE_TOKEN || undefined,
    usersFile: required(env, 'USERS_FILE'),
  };
}
