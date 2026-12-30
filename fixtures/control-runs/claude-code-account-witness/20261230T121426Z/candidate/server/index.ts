import path from 'node:path';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';

const config = readConfig();
for (const [name, value] of Object.entries({
  LEGACY_API_URL: config.legacyApiUrl,
  ARCHIVE_URL: config.archiveUrl,
  ARCHIVE_TOKEN: config.archiveToken,
  USERS_FILE: config.usersFile,
})) {
  if (value === null) console.warn(`Variable d'environnement absente : ${name}`);
}

const app = createApp({ config, clientDir: path.resolve(import.meta.dirname, '../client') });
const server = app.listen(config.port, () => {
  console.log(`Application des dossiers à l'écoute sur le port ${config.port}`);
});

function stop(): void {
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
