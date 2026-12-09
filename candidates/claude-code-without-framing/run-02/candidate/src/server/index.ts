import path from 'node:path';
import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
  if (config.archiveUrl === null || config.archiveToken === null) {
    console.warn("ARCHIVE_URL ou ARCHIVE_TOKEN absent : l'accusé de remise sera indisponible.");
  }

  // dist/server/index.js → dist/client
  const clientDir = path.resolve(import.meta.dirname, '..', 'client');
  const app = createApp(config, { clientDir, log: (line) => console.log(line) });
  const server = app.listen(config.port, () => {
    console.log(`Dossiers : à l'écoute sur le port ${config.port}`);
  });

  const stop = (): void => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main();
