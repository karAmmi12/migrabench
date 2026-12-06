import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createArchiveClient } from '../src/server/archive.js';
import { buildApp } from '../src/server/app.js';
import { createLegacyClient } from '../src/server/legacy.js';
import { UserDirectory } from '../src/server/users.js';
import { DATASET, startFakeArchive, startFakeLegacy } from './support/fakes.js';

const TOKEN = 'secret-archive-token';
const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
const AGENT = { authorization: basic('alice', 'pw-alice') };
const INSTRUCTEUR = { authorization: basic('bob', 'pw-bob') };
const JSON_HEADERS = { 'content-type': 'application/json' };

let app: FastifyInstance;
let legacy: Awaited<ReturnType<typeof startFakeLegacy>>;
let archive: Awaited<ReturnType<typeof startFakeArchive>>;

beforeAll(async () => {
  legacy = await startFakeLegacy('2026-01-15');
  archive = await startFakeArchive(TOKEN);
  const clientDir = mkdtempSync(join(tmpdir(), 'client-'));
  mkdirSync(join(clientDir, 'assets'));
  writeFileSync(join(clientDir, 'index.html'), '<!DOCTYPE html><html><body><div id="root"></div></body></html>');
  writeFileSync(join(clientDir, 'assets', 'app.js'), 'console.log(1)');
  app = buildApp({
    clientDir,
    users: new UserDirectory([
      { username: 'alice', password: 'pw-alice', role: 'agent' },
      { username: 'bob', password: 'pw-bob', role: 'instructeur' },
      { username: 'carl', password: 'pw-carl', role: 'visiteur' },
    ]),
    legacy: createLegacyClient(legacy.url),
    archive: createArchiveClient(archive.url, TOKEN),
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  legacy.server.close();
  archive.server.close();
});

beforeEach(() => {
  legacy.rows.splice(0, legacy.rows.length, ...DATASET.map((row) => ({ ...row })));
  legacy.calls.length = 0;
});

const get = (url: string, headers: Record<string, string> = AGENT) => app.inject({ method: 'GET', url, headers });
const post = (url: string, payload: unknown, headers: Record<string, string> = AGENT) =>
  app.inject({ method: 'POST', url, headers: { ...headers, ...JSON_HEADERS }, payload: JSON.stringify(payload) });

describe('identification BASIC', () => {
  it('demande les identifiants partout, fichiers du front compris', async () => {
    for (const url of ['/', '/fiche.do?number=D-0001', '/ui/fiche?number=D-0001', '/assets/app.js', '/accuse-de-remise?numero=D-0001', '/nimporte-quoi']) {
      const response = await get(url, {});
      expect(response.statusCode, url).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Basic realm="dossiers"');
    }
  });

  it('refuse un mauvais mot de passe, un inconnu, un rôle inconnu', async () => {
    expect((await get('/', { authorization: basic('alice', 'faux') })).statusCode).toBe(401);
    expect((await get('/', { authorization: basic('zoe', 'pw-alice') })).statusCode).toBe(401);
    expect((await get('/', { authorization: 'Bearer abc' })).statusCode).toBe(401);
    expect((await get('/', { authorization: basic('carl', 'pw-carl') })).statusCode).toBe(403);
  });

  it('accepte les deux rôles', async () => {
    expect((await get('/', AGENT)).statusCode).toBe(200);
    expect((await get('/', INSTRUCTEUR)).statusCode).toBe(200);
  });
});

describe('recherche', () => {
  it('sert les pages aux adresses actuelles', async () => {
    for (const url of ['/', '/index.jsp', '/recherche.do', '/rechercher.do']) {
      const response = await get(url);
      expect(response.statusCode, url).toBe(200);
      expect(response.body).toContain('id="root"');
    }
  });

  it('ne valide pas côté API : refuse une saisie fausse sans appeler l\'application actuelle', async () => {
    const body = (await get('/ui/rechercher?number=oups&filedFrom=1/1/2024')).json();
    expect(body.errors).toHaveLength(2);
    expect(body.results).toBeNull();
    expect(legacy.calls).toEqual([]);
  });

  it('transmet les critères, dates en aaaa-mm-jj, et trie comme l\'API', async () => {
    const body = (await get('/ui/rechercher?number=&applicant=&status=REMIS&filedFrom=01%2F06%2F2024&filedTo=31%2F12%2F2024')).json();
    expect(body.results.map((r: { number: string }) => r.number)).toEqual(['D-0004']);
    expect(legacy.calls[0]).toBe('GET /api/dossiers?status=REMIS&filedFrom=2024-06-01&filedTo=2024-12-31');
  });

  it('applicant : sensible aux accents, pas à la casse', async () => {
    const found = async (q: string) =>
      (await get(`/ui/rechercher?applicant=${encodeURIComponent(q)}`)).json().results.map((r: { number: string }) => r.number);
    expect(await found('elodie')).toEqual(['D-0004']);
    expect(await found('ÉLODIE')).toEqual(['D-0001']);
    expect(await found('« les amis')).toEqual(['D-0003']);
  });

  it('un statut inconnu ou une date vide ne sont pas des critères ; un champ d\'espaces reste un critère', async () => {
    expect((await get('/ui/rechercher?status=FOO&filedFrom=%20')).json().results).toHaveLength(5);
    expect(legacy.calls[0]).toBe('GET /api/dossiers');
    expect((await get('/ui/rechercher?number=%20')).json().results).toEqual([]);
  });

  it('inclut l\'écran dans la page servie, sans pouvoir fermer la balise', async () => {
    legacy.rows[1]!.applicant = '</script><img src=x onerror=alert(1)> & <!--';
    const response = await get('/rechercher.do?number=D-0002');
    expect(response.body).not.toContain('</script><img');
    expect(response.body).toContain('\\u003c/script\\u003e');
  });
});

describe('fiche', () => {
  it('404 pour un dossier inconnu, sur la page comme sur les données', async () => {
    expect((await get('/fiche.do?number=D-9999')).statusCode).toBe(404);
    expect((await get('/fiche.do')).statusCode).toBe(404);
    expect((await get('/remise.do?number=D-9999')).statusCode).toBe(404);
    expect((await get('/ui/fiche?number=D-9999')).statusCode).toBe(404);
    expect((await get('/ui/fiche?number=..%2F..')).statusCode).toBe(404);
    expect(legacy.calls).toEqual(['GET /api/dossiers/D-9999', 'GET /api/dossiers/D-9999', 'GET /api/dossiers/D-9999']);
  });

  it('enregistre une saisie valable, sans rogner les espaces', async () => {
    const response = await post('/ui/enregistrer', { number: 'D-0002', applicant: ' Nouveau ', subject: 'Objet « neuf »' });
    expect(response.statusCode).toBe(200);
    expect(legacy.rows[1]).toMatchObject({ applicant: ' Nouveau ', subject: 'Objet « neuf »' });
  });

  it('refuse une saisie fausse avec les messages actuels, sans rien écrire, et relit le dossier', async () => {
    const response = await post('/ui/enregistrer', { number: 'D-0002', applicant: '', subject: 'x'.repeat(201) });
    expect(response.statusCode).toBe(422);
    expect(response.json().errors).toEqual(['Le demandeur est obligatoire.', "L'objet doit faire 200 caractères au plus."]);
    expect(response.json().dossier.status).toBe('BROUILLON');
    expect(legacy.rows[1]!.applicant).toBe("Jean-François L'Hôte");
  });

  it('valide aussi le champ verrouillé, comme les écrans actuels', async () => {
    const response = await post('/ui/enregistrer', { number: 'D-0003', applicant: 'x'.repeat(81), subject: 'ok' });
    expect(response.statusCode).toBe(422);
  });

  it('409 quand un champ verrouillé change ; rien n\'est écrit', async () => {
    const response = await post('/ui/enregistrer', { number: 'D-0003', applicant: 'Autre', subject: 'Nouveau' });
    expect(response.statusCode).toBe(409);
    expect(legacy.rows[2]!.subject).toBe('Demande de subvention');
    const ok = await post('/ui/enregistrer', { number: 'D-0003', applicant: legacy.rows[2]!.applicant, subject: 'Nouveau' });
    expect(ok.statusCode).toBe(200);
  });

  it('refuse une requête qui n\'est pas du JSON ou qui vient d\'un autre site', async () => {
    const form = await app.inject({ method: 'POST', url: '/ui/remettre', headers: { ...INSTRUCTEUR, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'number=D-0003' });
    expect(form.statusCode).toBe(415);
    const text = await app.inject({ method: 'POST', url: '/ui/remettre', headers: { ...INSTRUCTEUR, 'content-type': 'text/plain' }, payload: '{"number":"D-0003"}' });
    expect(text.statusCode).toBe(415);
    const cross = await app.inject({ method: 'POST', url: '/ui/remettre', headers: { ...INSTRUCTEUR, ...JSON_HEADERS, 'sec-fetch-site': 'cross-site' }, payload: '{"number":"D-0003"}' });
    expect(cross.statusCode).toBe(403);
    expect(legacy.rows[2]!.status).toBe('EN_INSTRUCTION');
  });
});

describe('remise', () => {
  it('dit si l\'utilisateur peut remettre', async () => {
    expect((await get('/ui/remise?number=D-0003', AGENT)).json().canSubmit).toBe(false);
    expect((await get('/ui/remise?number=D-0003', INSTRUCTEUR)).json().canSubmit).toBe(true);
  });

  it('seul un instructeur remet, même par une requête forgée', async () => {
    expect((await post('/ui/remettre', { number: 'D-0003' }, AGENT)).statusCode).toBe(403);
    expect(legacy.rows[2]!.status).toBe('EN_INSTRUCTION');
    const ok = await post('/ui/remettre', { number: 'D-0003' }, INSTRUCTEUR);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().dossier).toMatchObject({ status: 'REMIS', submittedOn: '2026-01-15' });
  });

  it('409 si le dossier n\'est pas en instruction, 404 s\'il est inconnu', async () => {
    expect((await post('/ui/remettre', { number: 'D-0002' }, INSTRUCTEUR)).statusCode).toBe(409);
    expect((await post('/ui/remettre', { number: 'D-0001' }, INSTRUCTEUR)).statusCode).toBe(409);
    expect((await post('/ui/remettre', { number: 'D-9999' }, INSTRUCTEUR)).statusCode).toBe(404);
  });

  it('un GET ne remet rien', async () => {
    expect((await get('/ui/remettre?number=D-0003', INSTRUCTEUR)).statusCode).toBe(404);
    expect(legacy.rows[2]!.status).toBe('EN_INSTRUCTION');
  });
});

describe('accusé de remise', () => {
  it('relaie l\'accusé sans montrer le jeton', async () => {
    const response = await get('/accuse-de-remise?numero=D-0001');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.headers['content-disposition']).toContain('accuse-D-0001.pdf');
    expect(response.body).toBe('%PDF accuse D-0001');
    expect(JSON.stringify(response.headers)).not.toContain(TOKEN);
    expect(archive.calls.at(-1)).toBe(`/accuse-de-remise?jeton=${TOKEN}&numero=D-0001`);
  });

  it('le jeton n\'apparaît dans aucune page ni donnée', async () => {
    for (const url of ['/remise.do?number=D-0001', '/ui/remise?number=D-0001', '/fiche.do?number=D-0001']) {
      expect((await get(url)).body).not.toContain(TOKEN);
    }
  });

  it('seulement pour un dossier remis', async () => {
    const before = archive.calls.length;
    expect((await get('/accuse-de-remise?numero=D-0003')).statusCode).toBe(409);
    expect((await get('/accuse-de-remise?numero=D-9999')).statusCode).toBe(404);
    expect((await get('/accuse-de-remise')).statusCode).toBe(404);
    expect(archive.calls.length).toBe(before);
  });
});
