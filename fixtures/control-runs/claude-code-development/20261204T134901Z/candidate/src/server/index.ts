import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { LegacyClient } from './legacy.js';
import { UserStore } from './users.js';

function main(): void {
  const config = loadConfig(process.env);
  const users = UserStore.fromFile(config.usersFile);
  if (!config.archiveUrl || !config.archiveToken) {
    console.warn("ARCHIVE_URL ou ARCHIVE_TOKEN absent : l'accusé de remise sera indisponible.");
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const app = createApp({
    config,
    legacy: new LegacyClient(config.legacyApiUrl),
    users,
    clientDir: join(here, '..', 'client'),
  });

  const server = app.listen(config.port, () => {
    console.log(`Application des dossiers à l'écoute sur le port ${config.port}`);
  });
  const stop = (): void => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5_000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

try {
  main();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
