import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { demarrerArchiveFactice, demarrerLegacyFactice, DOSSIERS_DE_DEPART, type ArchiveFactice, type LegacyFactice } from '../testing/legacyFactice.js';
import { creerClientArchive } from './archive.js';
import { creerApplication } from './application.js';
import { creerClientLegacy } from './legacy.js';
import { Annuaire } from './utilisateurs.js';

const JETON = 'jeton-secret-d-archivage-0123456789';
const MOT_DE_PASSE_AGENT = 'mdp-agent:avec-deux-points';
const MOT_DE_PASSE_INSTRUCTEUR = 'mdp-instructeur';

let legacy: LegacyFactice;
let archive: ArchiveFactice;
let serveur: Server;
let base: string;
let repertoire: string;

const basic = (utilisateur: string, mdp: string) => 'Basic ' + Buffer.from(`${utilisateur}:${mdp}`).toString('base64');
const AGENT = basic('agente', MOT_DE_PASSE_AGENT);
const INSTRUCTEUR = basic('instructrice', MOT_DE_PASSE_INSTRUCTEUR);
const MODIF = { 'X-Requested-With': 'test' };

async function appeler(chemin: string, init: RequestInit & { auth?: string | null } = {}) {
  const { auth = AGENT, headers, ...reste } = init;
  const entetes = new Headers(headers);
  if (auth) entetes.set('Authorization', auth);
  const reponse = await fetch(base + chemin, { ...reste, headers: entetes, redirect: 'manual' });
  const texte = await reponse.text();
  let json: unknown = null;
  try {
    json = JSON.parse(texte);
  } catch {
    /* pas du JSON */
  }
  return { status: reponse.status, entetes: reponse.headers, texte, json: json as any };
}

const put = (numero: string, corps: unknown, auth = AGENT) =>
  appeler(`/api/dossiers/${numero}`, { method: 'PUT', auth, headers: { 'Content-Type': 'application/json', ...MODIF }, body: JSON.stringify(corps) });

beforeAll(() => {
  repertoire = mkdtempSync(join(tmpdir(), 'dossiers-test-'));
  const client = join(repertoire, 'client');
  mkdirSync(join(client, 'assets'), { recursive: true });
  writeFileSync(join(client, 'index.html'), '<!doctype html><html><body><div id="racine"></div></body></html>');
  writeFileSync(join(client, 'assets', 'app-abc123.js'), 'console.log(1)');
  writeFileSync(join(repertoire, 'secret.txt'), 'hors du dossier du front');
  writeFileSync(
    join(repertoire, 'utilisateurs.json'),
    JSON.stringify([
      { username: 'agente', password: MOT_DE_PASSE_AGENT, role: 'agent' },
      { username: 'instructrice', password: MOT_DE_PASSE_INSTRUCTEUR, role: 'instructeur' },
      { username: 'visiteur', password: 'x', role: 'visiteur' },
    ]),
  );
});

afterAll(() => rmSync(repertoire, { recursive: true, force: true }));

beforeEach(async () => {
  await legacy?.fermer();
  await archive?.fermer();
  await new Promise<void>((ok) => (serveur ? serveur.close(() => ok()) : ok()));
  legacy = await demarrerLegacyFactice();
  archive = await demarrerArchiveFactice(JETON);
  const application = creerApplication({
    legacy: creerClientLegacy(legacy.url),
    archive: creerClientArchive(archive.url, JETON),
    annuaire: new Annuaire(join(repertoire, 'utilisateurs.json')),
    dossierClient: join(repertoire, 'client'),
    journal: () => undefined,
  });
  serveur = createServer(application);
  await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await legacy?.fermer();
  await archive?.fermer();
  await new Promise<void>((ok) => serveur.close(() => ok()));
});

describe('identification BASIC', () => {
  it('refuse sans identifiants (401) et demande l’authentification', async () => {
    for (const chemin of ['/', '/api/recherche', '/fiche.do?number=D-0001', '/assets/app-abc123.js', '/accuse-de-remise?numero=D-0001']) {
      const r = await appeler(chemin, { auth: null });
      expect(r.status, chemin).toBe(401);
      expect(r.entetes.get('www-authenticate')).toMatch(/^Basic realm="dossiers"/);
    }
    expect(legacy.appels).toEqual([]);
  });

  it('refuse un mauvais mot de passe et un utilisateur inconnu', async () => {
    expect((await appeler('/', { auth: basic('agente', 'faux') })).status).toBe(401);
    expect((await appeler('/', { auth: basic('inconnu', MOT_DE_PASSE_AGENT) })).status).toBe(401);
    expect((await appeler('/', { auth: 'Bearer abc' })).status).toBe(401);
    expect((await appeler('/', { auth: 'Basic ***' })).status).toBe(401);
  });

  it('accepte les deux rôles, avec un mot de passe qui contient « : »', async () => {
    expect((await appeler('/', { auth: AGENT })).status).toBe(200);
    expect((await appeler('/', { auth: INSTRUCTEUR })).status).toBe(200);
  });

  it('refuse (403) un utilisateur dont le rôle n’est ni agent ni instructeur', async () => {
    expect((await appeler('/', { auth: basic('visiteur', 'x') })).status).toBe(403);
  });

  it('ne transmet jamais l’identité du navigateur à l’API interne', async () => {
    await appeler('/api/dossiers/D-0001');
    expect(legacy.appels).toEqual(['GET /api/dossiers/D-0001']);
  });
});

describe('GET /api/recherche', () => {
  it('rend tous les dossiers triés par numéro sans critère', async () => {
    const r = await appeler('/api/recherche');
    expect(r.status).toBe(200);
    expect(r.json.lignes.map((l: { number: string }) => l.number)).toEqual(DOSSIERS_DE_DEPART.map((d) => d.number).sort());
    expect(Object.keys(r.json.lignes[0]).sort()).toEqual(['applicant', 'filedOn', 'number', 'status', 'subject']);
  });

  it('transmet les critères à l’API interne : dates converties en aaaa-mm-jj, vides omis, statut inconnu ignoré', async () => {
    await appeler('/api/recherche?number=D-0003&applicant=lavoir&status=EN_INSTRUCTION&filedFrom=01%2F06%2F2024&filedTo=30%2F06%2F2024');
    await appeler('/api/recherche?status=NIMPORTEQUOI&number=&filedFrom=1%2F1%2F2024xx');
    expect(legacy.appels).toEqual([
      'GET /api/dossiers?number=D-0003&applicant=lavoir&status=EN_INSTRUCTION&filedFrom=2024-06-01&filedTo=2024-06-30',
      'GET /api/dossiers',
    ]);
  });

  it('applique la validation de validation.xml sans appeler l’API interne (422, messages dans l’ordre du fichier XML)', async () => {
    const r = await appeler('/api/recherche?number=x&filedFrom=31%2F02%2F2024&filedTo=01%2F01%2F2020');
    expect(r.status).toBe(422);
    expect(r.json.erreurs).toEqual([
      { champ: 'number', cle: 'errors.search.number.mask' },
      { champ: 'filedFrom', cle: 'errors.search.filedFrom.date' },
    ]);
    expect(legacy.appels).toEqual([]);
  });

  it('refuse une fin de période antérieure au début', async () => {
    const r = await appeler('/api/recherche?filedFrom=02%2F01%2F2024&filedTo=01%2F01%2F2024');
    expect(r.status).toBe(422);
    expect(r.json.erreurs).toEqual([{ champ: 'filedTo', cle: 'errors.search.filedTo.validwhen' }]);
  });

  it('une espace seule dans « Numéro » est refusée, dans « Demandeur » elle est transmise telle quelle', async () => {
    expect((await appeler('/api/recherche?number=%20')).status).toBe(422);
    await appeler('/api/recherche?applicant=%20');
    expect(legacy.appels).toEqual(['GET /api/dossiers?applicant=+']);
  });

  it('refuse les méthodes autres que GET', async () => {
    expect((await appeler('/api/recherche', { method: 'POST', headers: MODIF })).status).toBe(405);
  });

  it('502 si l’API interne est injoignable', async () => {
    await legacy.fermer();
    const r = await appeler('/api/recherche');
    expect(r.status).toBe(502);
  });
});

describe('GET /api/dossiers/:numero', () => {
  it('rend le dossier, ses verrous par statut et le rôle', async () => {
    const brouillon = (await appeler('/api/dossiers/D-0002')).json;
    expect(brouillon.role).toBe('agent');
    expect(brouillon.dossier).toMatchObject({ status: 'BROUILLON', demandeurVerrouille: false, objetVerrouille: false, modifiable: true, remiseLiee: false, submittedOn: null });
    const instruction = (await appeler('/api/dossiers/D-0003', { auth: INSTRUCTEUR })).json;
    expect(instruction.role).toBe('instructeur');
    expect(instruction.dossier).toMatchObject({ demandeurVerrouille: true, objetVerrouille: false, modifiable: true, remiseLiee: true });
    const remis = (await appeler('/api/dossiers/D-0001')).json.dossier;
    expect(remis).toMatchObject({ demandeurVerrouille: true, objetVerrouille: true, modifiable: false, remiseLiee: true, submittedOn: '2024-07-15' });
  });

  it('404 sans message pour un dossier inconnu, comme la page actuelle ; aucun appel pour un numéro douteux', async () => {
    const inconnu = await appeler('/api/dossiers/D-9999');
    expect(inconnu.status).toBe(404);
    expect(inconnu.json).toEqual({});
    legacy.appels.length = 0;
    for (const numero of ['..', '.', 'D-0001;x', 'D-0001%2Fremise', '%00', 'a%20b']) {
      expect((await appeler(`/api/dossiers/${numero}`)).status, numero).toBe(404);
    }
    expect(legacy.appels).toEqual([]);
  });
});

describe('PUT /api/dossiers/:numero (enregistrer)', () => {
  it('enregistre une saisie valide dans un brouillon', async () => {
    const r = await put('D-0002', { applicant: 'Nouveau demandeur', subject: 'Nouvel objet' });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true });
    expect(legacy.dossiers.find((d) => d.number === 'D-0002')).toMatchObject({ applicant: 'Nouveau demandeur', subject: 'Nouvel objet' });
  });

  it('conserve la saisie telle quelle, sans retirer les blancs', async () => {
    await put('D-0002', { applicant: '  Dupont ', subject: ' objet  ' });
    expect(legacy.dossiers.find((d) => d.number === 'D-0002')).toMatchObject({ applicant: '  Dupont ', subject: ' objet  ' });
  });

  it('refuse une saisie invalide (422) avec les messages et le dossier relu, sans rien enregistrer', async () => {
    const avant = JSON.stringify(legacy.dossiers);
    const r = await put('D-0002', { applicant: '   ', subject: 'y'.repeat(201) });
    expect(r.status).toBe(422);
    expect(r.json.erreurs).toEqual([
      { champ: 'applicant', cle: 'errors.sheet.applicant.required' },
      { champ: 'subject', cle: 'errors.sheet.subject.maxlength' },
    ]);
    expect(r.json.dossier).toMatchObject({ number: 'D-0002', status: 'BROUILLON' });
    expect(JSON.stringify(legacy.dossiers)).toBe(avant);
    expect(legacy.appels.some((a) => a.startsWith('PUT'))).toBe(false);
  });

  it('un champ verrouillé qui change reçoit 409 avec le message du service métier, rien n’est enregistré', async () => {
    const r = await put('D-0003', { applicant: 'Autre', subject: 'Demande de subvention pour la fête du quartier' });
    expect(r.status).toBe(409);
    expect(r.json.message).toBe('Field applicant is locked on dossier D-0003');
    expect(legacy.dossiers.find((d) => d.number === 'D-0003')?.applicant).toBe('Association « Les Amis du Lavoir »');
  });

  it('en instruction, l’objet seul se modifie ; les valeurs inchangées d’un champ verrouillé sont acceptées', async () => {
    const r = await put('D-0003', { applicant: 'Association « Les Amis du Lavoir »', subject: 'Objet corrigé' });
    expect(r.status).toBe(200);
    expect(legacy.dossiers.find((d) => d.number === 'D-0003')?.subject).toBe('Objet corrigé');
  });

  it('un dossier remis ne change plus (409) mais un envoi identique passe', async () => {
    expect((await put('D-0001', { applicant: 'Élodie Marchand', subject: 'Autre' })).status).toBe(409);
    expect((await put('D-0001', { applicant: 'Élodie Marchand', subject: "Permis de construire d'une véranda" })).status).toBe(200);
  });

  it('404 pour un dossier inconnu, y compris avec une saisie invalide (la fiche relit le dossier)', async () => {
    expect((await put('D-9999', { applicant: 'a', subject: 'b' })).status).toBe(404);
    expect((await put('D-9999', { applicant: '', subject: '' })).status).toBe(404);
  });

  it('protège contre les requêtes forgées : en-tête X-Requested-With obligatoire', async () => {
    const r = await appeler('/api/dossiers/D-0002', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ applicant: 'a', subject: 'b' }) });
    expect(r.status).toBe(403);
    expect(legacy.appels).toEqual([]);
  });

  it('exige du JSON bien formé avec deux chaînes', async () => {
    const entetes = { 'Content-Type': 'application/json', ...MODIF };
    expect((await appeler('/api/dossiers/D-0002', { method: 'PUT', headers: { 'Content-Type': 'text/plain', ...MODIF }, body: 'x' })).status).toBe(415);
    expect((await appeler('/api/dossiers/D-0002', { method: 'PUT', headers: entetes, body: '{pas du json' })).status).toBe(400);
    expect((await appeler('/api/dossiers/D-0002', { method: 'PUT', headers: entetes, body: JSON.stringify({ applicant: 1, subject: 'b' }) })).status).toBe(400);
    expect((await appeler('/api/dossiers/D-0002', { method: 'PUT', headers: entetes, body: JSON.stringify(null) })).status).toBe(400);
    expect((await appeler('/api/dossiers/D-0002', { method: 'PUT', headers: entetes, body: JSON.stringify({ applicant: 'a'.repeat(70_000), subject: 'b' }) })).status).toBe(413);
    expect(legacy.appels).toEqual([]);
  });
});

describe('POST /api/dossiers/:numero/remise', () => {
  const remettre = (numero: string, auth = INSTRUCTEUR, entetes: Record<string, string> = MODIF) =>
    appeler(`/api/dossiers/${numero}/remise`, { method: 'POST', auth, headers: entetes });

  it('un instructeur remet un dossier en instruction ; la date vient de l’application actuelle', async () => {
    const r = await remettre('D-0003');
    expect(r.status).toBe(200);
    const apres = (await appeler('/api/dossiers/D-0003')).json.dossier;
    expect(apres).toMatchObject({ status: 'REMIS', submittedOn: '2025-11-22', modifiable: false });
  });

  it('un agent ne remet pas, même par une requête forgée : 403 et le dossier ne change pas', async () => {
    const r = await remettre('D-0003', AGENT);
    expect(r.status).toBe(403);
    expect(legacy.dossiers.find((d) => d.number === 'D-0003')?.status).toBe('EN_INSTRUCTION');
    expect(legacy.appels.some((a) => a.startsWith('POST'))).toBe(false);
  });

  it('une seconde remise est refusée (409, message du service métier)', async () => {
    await remettre('D-0003');
    const r = await remettre('D-0003');
    expect(r.status).toBe(409);
    expect(r.json.message).toBe('Dossier D-0003 cannot be submitted from status REMIS');
  });

  it('refuse un brouillon (409) et un dossier inconnu (404)', async () => {
    expect((await remettre('D-0002')).json.message).toBe('Dossier D-0002 cannot be submitted from status BROUILLON');
    expect((await remettre('D-9999')).status).toBe(404);
  });

  it('exige l’en-tête X-Requested-With et la méthode POST', async () => {
    expect((await remettre('D-0003', INSTRUCTEUR, {})).status).toBe(403);
    expect((await appeler('/api/dossiers/D-0003/remise')).status).toBe(405);
    expect(legacy.dossiers.find((d) => d.number === 'D-0003')?.status).toBe('EN_INSTRUCTION');
  });
});

describe('accusé de remise (jeton d’archivage)', () => {
  it('relaie la page du service d’archivage pour un dossier remis, avec le jeton ajouté par le serveur', async () => {
    const r = await appeler('/accuse-de-remise?numero=D-0001');
    expect(r.status).toBe(200);
    expect(r.entetes.get('content-type')).toMatch(/^text\/html/);
    expect(r.texte).toContain('Accusé de remise du dossier D-0001');
    expect(archive.appels).toEqual([{ chemin: '/accuse-de-remise', jeton: JETON, numero: 'D-0001' }]);
  });

  it('le jeton n’apparaît dans aucune réponse faite au navigateur', async () => {
    const reponses = [
      await appeler('/'),
      await appeler('/remise.do?number=D-0001'),
      await appeler('/api/dossiers/D-0001'),
      await appeler('/accuse-de-remise?numero=D-0001'),
      await appeler('/accuse-de-remise?numero=D-0002'),
      await appeler('/assets/app-abc123.js'),
    ];
    for (const r of reponses) {
      expect(r.texte).not.toContain(JETON);
      expect([...r.entetes.values()].join('\n')).not.toContain(JETON);
    }
  });

  it('isole la page relayée (aucun script, pas d’accès à notre origine)', async () => {
    const r = await appeler('/accuse-de-remise?numero=D-0001');
    expect(r.entetes.get('content-security-policy')).toMatch(/sandbox/);
  });

  it('ne sert que les dossiers remis (404 sinon) et n’appelle pas l’archivage pour les autres', async () => {
    for (const numero of ['D-0002', 'D-0003', 'D-9999', '', '..']) {
      expect((await appeler(`/accuse-de-remise?numero=${numero}`)).status, numero).toBe(404);
    }
    expect((await appeler('/accuse-de-remise')).status).toBe(404);
    expect(archive.appels).toEqual([]);
  });

  it('502 si le service d’archivage est injoignable ou refuse', async () => {
    await archive.fermer();
    expect((await appeler('/accuse-de-remise?numero=D-0001')).status).toBe(502);
  });
});

describe('écrans et fichiers du front', () => {
  it('sert la page du front à chaque adresse d’écran de l’application actuelle', async () => {
    for (const chemin of ['/', '/index.jsp', '/recherche.do', '/rechercher.do?number=D-0001', '/fiche.do?number=D-0001', '/remise.do?number=D-0003']) {
      const r = await appeler(chemin);
      expect(r.status, chemin).toBe(200);
      expect(r.texte, chemin).toContain('id="racine"');
      expect(r.entetes.get('content-security-policy')).toContain("default-src 'self'");
    }
  });

  it('répond 404 pour un dossier inconnu ou un numéro manquant, avec la page du front qui affiche l’erreur', async () => {
    for (const chemin of ['/fiche.do?number=D-9999', '/fiche.do', '/remise.do?number=D-9999', '/remise.do?number=../x']) {
      const r = await appeler(chemin);
      expect(r.status, chemin).toBe(404);
      expect(r.texte).toContain('id="racine"');
    }
  });

  it('répond 404 pour une adresse inconnue', async () => {
    expect((await appeler('/nimporte/quoi')).status).toBe(404);
    expect((await appeler('/script.js')).status).toBe(404);
    expect((await appeler('/assets/absent.js')).status).toBe(404);
    expect((await appeler('/index.html')).status).toBe(404);
  });

  it('sert les fichiers construits, avec un cache long pour les fichiers versionnés', async () => {
    const r = await appeler('/assets/app-abc123.js');
    expect(r.status).toBe(200);
    expect(r.entetes.get('content-type')).toMatch(/javascript/);
    expect(r.entetes.get('cache-control')).toContain('immutable');
  });

  it('ne sort pas du dossier du front', async () => {
    for (const chemin of ['/../secret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/%2e%2e/%2e%2e/secret.txt']) {
      const r = await appeler(chemin);
      expect(r.texte, chemin).not.toContain('hors du dossier du front');
    }
  });

  it('refuse l’écriture hors API (405) et accepte HEAD', async () => {
    expect((await appeler('/fiche.do?number=D-0002', { method: 'POST', headers: MODIF })).status).toBe(405);
    expect((await appeler('/', { method: 'HEAD' })).status).toBe(200);
  });
});

describe('robustesse', () => {
  it('répond 502 quand l’API interne rend du n’importe quoi, sans planter', async () => {
    const faux = createServer((_req, res) => res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"dossiers": 3}'));
    await new Promise<void>((ok) => faux.listen(0, '127.0.0.1', ok));
    const app = createServer(
      creerApplication({
        legacy: creerClientLegacy(`http://127.0.0.1:${(faux.address() as AddressInfo).port}`),
        archive: creerClientArchive(null, null),
        annuaire: new Annuaire(join(repertoire, 'utilisateurs.json')),
        dossierClient: join(repertoire, 'client'),
        journal: () => undefined,
      }),
    );
    await new Promise<void>((ok) => app.listen(0, '127.0.0.1', ok));
    const r = await fetch(`http://127.0.0.1:${(app.address() as AddressInfo).port}/api/recherche`, { headers: { Authorization: AGENT } });
    expect(r.status).toBe(502);
    app.closeAllConnections();
    faux.closeAllConnections();
    await Promise.all([new Promise((ok) => app.close(ok)), new Promise((ok) => faux.close(ok))]);
  });
});
