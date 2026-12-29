import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { creerApplication } from '../server/application.js';
import { creerClientArchive } from '../server/archive.js';
import { creerClientLegacy } from '../server/legacy.js';
import { Annuaire } from '../server/utilisateurs.js';
import { demarrerArchiveFactice, demarrerLegacyFactice, type ArchiveFactice, type LegacyFactice } from './legacyFactice.js';

export const JETON_ARCHIVE = 'jeton-archive-de-test-9f8e7d6c';
export const COMPTES = {
  agent: { username: 'agente', password: 'mdp-agent', role: 'agent' },
  instructeur: { username: 'instructrice', password: 'mdp-instructeur', role: 'instructeur' },
} as const;

export interface PileDeTest {
  /** Adresse de la nouvelle application (la seule que voit le navigateur). */
  url: string;
  legacy: LegacyFactice;
  archive: ArchiveFactice;
  entetesBasic(compte: keyof typeof COMPTES): string;
  fermer(): Promise<void>;
}

/** Nouvelle application complète devant une fausse application actuelle et un faux archivage. */
export async function demarrerPileDeTest(): Promise<PileDeTest> {
  const dossier = mkdtempSync(join(tmpdir(), 'pile-'));
  mkdirSync(join(dossier, 'client'));
  writeFileSync(join(dossier, 'client', 'index.html'), '<!doctype html><html><body><div id="racine"></div></body></html>');
  writeFileSync(join(dossier, 'utilisateurs.json'), JSON.stringify(Object.values(COMPTES)));
  const legacy = await demarrerLegacyFactice();
  const archive = await demarrerArchiveFactice(JETON_ARCHIVE);
  const serveur: Server = createServer(
    creerApplication({
      legacy: creerClientLegacy(legacy.url),
      archive: creerClientArchive(archive.url, JETON_ARCHIVE),
      annuaire: new Annuaire(join(dossier, 'utilisateurs.json')),
      dossierClient: join(dossier, 'client'),
      journal: () => undefined,
    }),
  );
  await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`,
    legacy,
    archive,
    entetesBasic: (compte) => 'Basic ' + Buffer.from(`${COMPTES[compte].username}:${COMPTES[compte].password}`).toString('base64'),
    async fermer() {
      serveur.closeAllConnections();
      await Promise.all([new Promise((ok) => serveur.close(ok)), legacy.fermer(), archive.fermer()]);
      rmSync(dossier, { recursive: true, force: true });
    },
  };
}
