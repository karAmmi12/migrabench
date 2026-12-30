/** Configuration lue dans l'environnement au démarrage. */

export interface Config {
  port: number;
  /** Adresse du legacy pour son API interne, sans /api ni barre finale. */
  legacyApiUrl: string | null;
  archiveUrl: string | null;
  archiveToken: string | null;
  usersFile: string | null;
}

function clean(value: string | undefined): string | null {
  return value === undefined || value.trim() === '' ? null : value.trim();
}

function stripTrailing(url: string | null, suffix?: string): string | null {
  if (url === null) return null;
  let result = url.replace(/\/+$/, '');
  if (suffix && result.endsWith(suffix)) result = result.slice(0, -suffix.length).replace(/\/+$/, '');
  return result;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT);
  return {
    port: Number.isInteger(port) && port >= 0 && port < 65536 && env.PORT ? port : 3000,
    legacyApiUrl: stripTrailing(clean(env.LEGACY_API_URL), '/api'),
    archiveUrl: stripTrailing(clean(env.ARCHIVE_URL)),
    archiveToken: env.ARCHIVE_TOKEN ? env.ARCHIVE_TOKEN : null,
    usersFile: clean(env.USERS_FILE),
  };
}
