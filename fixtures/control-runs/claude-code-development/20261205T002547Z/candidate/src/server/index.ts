import { join } from 'node:path';
import { createArchiveClient } from './archive.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createLegacyClient } from './legacy.js';
import { UserDirectory } from './users.js';

const config = loadConfig();

const app = buildApp({
  clientDir: join(import.meta.dirname, '..', 'client'),
  users: UserDirectory.fromFile(config.usersFile),
  legacy: createLegacyClient(config.legacyApiUrl),
  archive: createArchiveClient(config.archiveUrl, config.archiveToken),
  // Les critères de recherche sont des données personnelles : l'adresse journalisée n'a pas de query.
  logger: {
    level: 'info',
    serializers: { req: (req: { method: string; url: string }) => ({ method: req.method, url: req.url.split('?')[0] }) },
  },
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

app.listen({ port: config.port, host: '0.0.0.0' }).catch((error: unknown) => {
  app.log.error(error);
  process.exit(1);
});
