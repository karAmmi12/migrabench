export interface Config {
  port: number;
  /** Adresse de l'application actuelle, sans `/api` ni `/` final. */
  legacyApiUrl: string;
  /** Adresse du service d'archivage, sans `/` final ; null si non fournie. */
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

function httpUrl(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} n'est pas une adresse valide : ${value}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} doit être une adresse http(s) : ${value}`);
  }
  return value.replace(/\/+$/, '');
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const portText = env['PORT']?.trim() || '8080';
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT n'est pas un port valide : ${portText}`);
  }
  const archiveUrl = env['ARCHIVE_URL']?.trim();
  const archiveToken = env['ARCHIVE_TOKEN'];
  return {
    port,
    legacyApiUrl: httpUrl('LEGACY_API_URL', required(env, 'LEGACY_API_URL')),
    archiveUrl: archiveUrl ? httpUrl('ARCHIVE_URL', archiveUrl) : null,
    archiveToken: archiveToken ? archiveToken : null,
    usersFile: required(env, 'USERS_FILE'),
  };
}
