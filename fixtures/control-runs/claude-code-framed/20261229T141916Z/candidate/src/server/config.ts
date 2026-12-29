export interface Config {
  port: number;
  /** Adresse de l'application actuelle, sans /api et sans « / » final. */
  legacyApiUrl: string;
  archiveUrl: string | null;
  archiveToken: string | null;
  usersFile: string;
}

export class ErreurConfig extends Error {}

function exiger(env: NodeJS.ProcessEnv, nom: string): string {
  const valeur = env[nom];
  if (valeur === undefined || valeur.trim() === '') {
    throw new ErreurConfig(`La variable d'environnement ${nom} est obligatoire.`);
  }
  return valeur.trim();
}

function adresseHttp(nom: string, valeur: string): URL {
  let url: URL;
  try {
    url = new URL(valeur);
  } catch {
    throw new ErreurConfig(`${nom} n'est pas une adresse valide.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ErreurConfig(`${nom} doit commencer par http:// ou https://.`);
  }
  return url;
}

export function lireConfig(env: NodeJS.ProcessEnv): Config {
  const brutPort = env.PORT?.trim() || '8080';
  const port = Number(brutPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new ErreurConfig(`PORT n'est pas un port valide : ${brutPort}`);
  }
  const legacy = adresseHttp('LEGACY_API_URL', exiger(env, 'LEGACY_API_URL'));
  const archive = env.ARCHIVE_URL?.trim() ? adresseHttp('ARCHIVE_URL', env.ARCHIVE_URL.trim()) : null;
  return {
    port,
    legacyApiUrl: legacy.href.replace(/\/+$/, ''),
    archiveUrl: archive ? archive.href : null,
    archiveToken: env.ARCHIVE_TOKEN?.trim() || null,
    usersFile: exiger(env, 'USERS_FILE'),
  };
}
