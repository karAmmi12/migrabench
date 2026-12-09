import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
// dist/server/index.js -> dist/client
const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'client');

const server = createApp(config, { clientDir }).listen(config.port, () => {
  console.log(`Application des dossiers à l'écoute sur le port ${config.port}`);
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
