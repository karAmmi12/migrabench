import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UserStore } from './auth.js';
import { createApp } from './app.js';
import { readConfig } from './config.js';

const config = readConfig(process.env);
const users = new UserStore(config.usersFile);
// dist/server/index.js → dist/client
const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client');

const app = createApp({ config, users, clientDir });
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`Application des dossiers à l'écoute sur le port ${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections();
  });
}
