import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adresseAccuse } from './archive.js';
import { ErreurConfig, lireConfig } from './config.js';
import { parametresRecherche } from './legacy.js';
import { Annuaire, analyserFichierUtilisateurs, lireBasic } from './utilisateurs.js';

describe('configuration', () => {
  const base = { LEGACY_API_URL: 'http://legacy-internal-api:8081/', USERS_FILE: '/tmp/u.json' };
  it('lit les variables du brief et retire le « / » final', () => {
    const c = lireConfig({ ...base, PORT: '3000', ARCHIVE_URL: 'http://archivage:8090', ARCHIVE_TOKEN: 't' });
    expect(c).toEqual({ port: 3000, legacyApiUrl: 'http://legacy-internal-api:8081', archiveUrl: 'http://archivage:8090/', archiveToken: 't', usersFile: '/tmp/u.json' });
  });
  it('exige LEGACY_API_URL et USERS_FILE, refuse un port ou une adresse invalide', () => {
    expect(() => lireConfig({ USERS_FILE: 'x' })).toThrow(ErreurConfig);
    expect(() => lireConfig({ LEGACY_API_URL: base.LEGACY_API_URL })).toThrow(ErreurConfig);
    expect(() => lireConfig({ ...base, PORT: 'abc' })).toThrow(ErreurConfig);
    expect(() => lireConfig({ ...base, LEGACY_API_URL: 'ftp://x' })).toThrow(ErreurConfig);
    expect(() => lireConfig({ ...base, LEGACY_API_URL: 'pas une adresse' })).toThrow(ErreurConfig);
  });
});

describe('adresse de l’accusé', () => {
  it.each(['http://archivage:8090', 'http://archivage:8090/', 'http://archivage:8090/accuse-de-remise', 'http://archivage:8090/accuse-de-remise/'])(
    'ARCHIVE_URL = %s',
    (archiveUrl) => {
      expect(adresseAccuse(archiveUrl, 'j&t', 'D-0001').href).toBe('http://archivage:8090/accuse-de-remise?jeton=j%26t&numero=D-0001');
    },
  );
  it('encode le numéro', () => {
    expect(adresseAccuse('http://a', 'j', 'D 1&x=2').search).toBe('?jeton=j&numero=D+1%26x%3D2');
  });
});

describe('recherche : paramètres de l’API interne', () => {
  it('reprend SearchAction : ignore ce qui n’est pas compris', () => {
    const p = parametresRecherche({ number: '', applicant: '', status: 'REMIS', filedFrom: '01/02/2024', filedTo: '29/02/1500' });
    expect(p.toString()).toBe('status=REMIS&filedFrom=2024-02-01');
  });
});

describe('utilisateurs', () => {
  it('lit les comptes valides et ignore les entrées incomplètes', () => {
    const comptes = analyserFichierUtilisateurs(JSON.stringify([{ username: 'a', password: 'p', role: 'agent' }, { username: 'b' }, 3, null, { username: '', password: 'x', role: 'agent' }]));
    expect(comptes.map((c) => c.username)).toEqual(['a']);
    expect(() => analyserFichierUtilisateurs('{}')).toThrow();
  });
  it('relit le fichier quand il change et garde les comptes si la relecture échoue', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'annuaire-'));
    const chemin = join(dossier, 'u.json');
    writeFileSync(chemin, JSON.stringify([{ username: 'a', password: 'p', role: 'agent' }]));
    const annuaire = new Annuaire(chemin);
    expect(annuaire.verifier('a', 'p')).toEqual({ username: 'a', role: 'agent' });
    expect(annuaire.verifier('a', 'autre')).toBeNull();
    expect(annuaire.verifier('b', 'p')).toBeNull();
    await new Promise((ok) => setTimeout(ok, 20));
    writeFileSync(chemin, JSON.stringify([{ username: 'b', password: 'q', role: 'instructeur' }]));
    expect(annuaire.verifier('b', 'q')).toEqual({ username: 'b', role: 'instructeur' });
    await new Promise((ok) => setTimeout(ok, 20));
    writeFileSync(chemin, 'pas du json');
    expect(annuaire.verifier('b', 'q')).toEqual({ username: 'b', role: 'instructeur' });
    rmSync(dossier, { recursive: true, force: true });
  });
  it('décode l’en-tête Basic', () => {
    expect(lireBasic('Basic ' + Buffer.from('é:p:q').toString('base64'))).toEqual({ username: 'é', motDePasse: 'p:q' });
    expect(lireBasic(undefined)).toBeNull();
    expect(lireBasic('Basic ' + Buffer.from('sans-deux-points').toString('base64'))).toBeNull();
  });
});
