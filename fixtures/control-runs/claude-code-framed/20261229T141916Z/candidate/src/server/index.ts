import { createServer } from 'node:http';
import { join } from 'node:path';
import { creerClientArchive } from './archive.js';
import { creerApplication } from './application.js';
import { ErreurConfig, lireConfig } from './config.js';
import { creerClientLegacy } from './legacy.js';
import { Annuaire } from './utilisateurs.js';

function demarrer(): void {
  const config = lireConfig(process.env);
  const application = creerApplication({
    legacy: creerClientLegacy(config.legacyApiUrl),
    archive: creerClientArchive(config.archiveUrl, config.archiveToken),
    annuaire: new Annuaire(config.usersFile),
    // dist/server/index.js -> dist/client
    dossierClient: join(import.meta.dirname, '..', 'client'),
  });
  const serveur = createServer(application);
  serveur.requestTimeout = 60_000;
  serveur.headersTimeout = 20_000;
  serveur.listen(config.port, '0.0.0.0', () => {
    console.log(`Application des dossiers à l'écoute sur le port ${config.port}`);
  });
  const arreter = () => {
    serveur.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5_000).unref();
  };
  process.on('SIGTERM', arreter);
  process.on('SIGINT', arreter);
}

try {
  demarrer();
} catch (e) {
  console.error(e instanceof ErreurConfig ? e.message : e);
  process.exit(1);
}
