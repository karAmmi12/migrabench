import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUTH, startHarness, type Harness } from './helpers.js';

let h: Harness;

beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h.stop());
beforeEach(() => {
  h.archiveRequests.length = 0;
});

const get = (url: string, auth = AUTH.agent) => fetch(h.base + url, { headers: { Authorization: auth } });
const send = (method: string, url: string, body?: unknown, auth = AUTH.agent, headers: Record<string, string> = { 'X-Requested-With': 'dossiers' }) =>
  fetch(h.base + url, {
    method,
    headers: { Authorization: auth, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });

describe('authentification', () => {
  it('demande une authentification BASIC, sur les écrans comme sur l’API', async () => {
    for (const url of ['/', '/fiche.do?number=D-0001', '/api/dossiers/D-0001', '/assets/x.js']) {
      const r = await fetch(h.base + url);
      expect(r.status, url).toBe(401);
      expect(r.headers.get('www-authenticate')).toBe('Basic realm="dossiers"');
    }
  });

  it('refuse un mauvais mot de passe, accepte un mot de passe avec « : » et accents', async () => {
    expect((await get('/', 'Basic ' + Buffer.from('alice:nope').toString('base64'))).status).toBe(401);
    expect((await get('/', AUTH.instructeur)).status).toBe(200);
  });

  it('refuse (403) un utilisateur dont le rôle n’est ni agent ni instructeur', async () => {
    expect((await get('/', AUTH.stranger)).status).toBe(403);
  });
});

describe('front', () => {
  it('sert l’application aux adresses des écrans actuels', async () => {
    for (const url of ['/', '/recherche.do', '/rechercher.do?number=', '/fiche.do?number=D-0001', '/remise.do?number=D-0001']) {
      const r = await get(url);
      expect(r.status, url).toBe(200);
      expect(await r.text()).toContain('<div id="root">');
    }
    expect((await get('/inconnu')).status).toBe(404);
  });
});

describe('recherche', () => {
  const rows = async (qs: string) => ((await (await get('/api/recherche' + qs)).json()) as { rows: { number: string }[] }).rows.map((r) => r.number);

  it('liste tout, trié par numéro, sans critère', async () => {
    const all = await rows('');
    expect(all).toHaveLength(30);
    expect(all[0]).toBe('D-0001');
    expect(await rows('?number=&applicant=&status=&filedFrom=&filedTo=')).toHaveLength(30);
  });

  it('formate les lignes comme l’écran', async () => {
    const [row] = ((await (await get('/api/recherche?number=D-0003')).json()) as { rows: unknown[] }).rows;
    expect(row).toEqual({
      number: 'D-0003',
      applicant: 'Association « Les Amis du Lavoir »',
      subject: 'Demande de subvention pour la fête du quartier',
      statusLabel: 'En instruction',
      filedOn: '03/06/2024',
    });
  });

  it('filtre : demandeur sans casse mais sensible aux accents, statut, dates incluses', async () => {
    expect(await rows('?applicant=elodie')).toEqual(['D-0004']);
    expect(await rows('?applicant=%C3%89LODIE')).toEqual(['D-0001']);
    expect(await rows('?status=REMIS&filedFrom=06/05/2024&filedTo=18/06/2024')).toEqual(['D-0001', 'D-0004']);
    expect(await rows('?status=BROUILLON&applicant=l%27h')).toEqual(['D-0002']);
  });

  it('ignore un statut inconnu', async () => {
    expect(await rows('?status=NIMPORTE')).toHaveLength(30);
  });

  it('refuse une saisie invalide avec les messages, sans interroger l’API interne', async () => {
    h.legacy.requests.length = 0;
    const r = await get('/api/recherche?number=D-1&filedFrom=1/1/2024&filedTo=2024-01-01');
    expect(r.status).toBe(422);
    expect(await r.json()).toEqual({
      errors: [
        'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
        'La date « Déposé du » doit être au format jj/mm/aaaa.',
        'La date « Déposé au » doit être au format jj/mm/aaaa.',
      ],
    });
    expect(h.legacy.requests).toEqual([]);
  });

  it('transmet tel quel un numéro fait d’espaces (aucun résultat, comme avant)', async () => {
    expect(await rows('?number=%20')).toEqual([]);
  });
});

describe('fiche', () => {
  const read = async (n: string) => ((await (await get(`/api/dossiers/${n}`)).json()) as { dossier: Record<string, unknown>; role: string });

  it('donne les verrous selon le statut', async () => {
    const draft = (await read('D-0002')).dossier;
    expect([draft.applicantLocked, draft.subjectLocked, draft.editable, draft.submissionLinked]).toEqual([false, false, true, false]);
    const inInstruction = (await read('D-0003')).dossier;
    expect([inInstruction.applicantLocked, inInstruction.subjectLocked, inInstruction.editable, inInstruction.submissionLinked]).toEqual([true, false, true, true]);
    const done = (await read('D-0001')).dossier;
    expect([done.applicantLocked, done.subjectLocked, done.editable, done.submissionLinked]).toEqual([true, true, false, true]);
    expect(done.submittedOn).toBe('15/07/2024');
    expect(done.filedOn).toBe('06/05/2024');
  });

  it('404 pour un dossier inconnu ou un numéro impossible', async () => {
    for (const n of ['D-9999', '..', 'a%2Fb']) expect((await get(`/api/dossiers/${n}`)).status, n).toBe(404);
  });

  it('enregistre, sans toucher aux espaces saisis', async () => {
    const r = await send('PUT', '/api/dossiers/D-0005', { applicant: ' Gaëlle  Le Bihan ', subject: 'Nouvel objet' });
    expect(r.status).toBe(200);
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0005')).toMatchObject({ applicant: ' Gaëlle  Le Bihan ', subject: 'Nouvel objet' });
  });

  it('refuse la saisie invalide (422) avec le dossier relu, et n’enregistre rien', async () => {
    const before = h.legacy.dossiers.find((d) => d.number === 'D-0008')!.subject;
    const r = await send('PUT', '/api/dossiers/D-0008', { applicant: '', subject: 'x'.repeat(201) });
    expect(r.status).toBe(422);
    const body = (await r.json()) as { errors: string[]; dossier: { number: string } };
    expect(body.errors).toEqual(['Le demandeur est obligatoire.', "L'objet doit faire 200 caractères au plus."]);
    expect(body.dossier.number).toBe('D-0008');
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0008')!.subject).toBe(before);
  });

  it('applique le verrou du statut (409) : seul l’objet bouge en instruction, rien sur un dossier remis', async () => {
    expect((await send('PUT', '/api/dossiers/D-0003', { applicant: 'Autre', subject: 'ok' })).status).toBe(409);
    expect((await send('PUT', '/api/dossiers/D-0003', { applicant: 'Association « Les Amis du Lavoir »', subject: 'Objet revu' })).status).toBe(200);
    expect((await send('PUT', '/api/dossiers/D-0001', { applicant: 'Élodie Marchand', subject: 'Autre' })).status).toBe(409);
  });

  it('404 sur un dossier inconnu, 400 sur un corps illisible', async () => {
    expect((await send('PUT', '/api/dossiers/D-9999', { applicant: 'a', subject: 'b' })).status).toBe(404);
    expect((await send('PUT', '/api/dossiers/D-9999', { applicant: '', subject: '' })).status).toBe(404);
    expect((await send('PUT', '/api/dossiers/D-0002', { applicant: 1, subject: 'b' })).status).toBe(400);
  });
});

describe('remise', () => {
  it('réserve la remise aux instructeurs, même sur une requête forgée', async () => {
    const r = await send('POST', '/api/dossiers/D-0006/remise', undefined, AUTH.agent);
    expect(r.status).toBe(403);
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0006')!.status).toBe('EN_INSTRUCTION');
  });

  it('remet un dossier en instruction, daté du jour de l’horloge de l’application actuelle', async () => {
    const r = await send('POST', '/api/dossiers/D-0006/remise', undefined, AUTH.instructeur);
    expect(r.status).toBe(200);
    const { dossier, role } = (await r.json()) as { dossier: { status: string; submittedOn: string }; role: string };
    expect([dossier.status, dossier.submittedOn, role]).toEqual(['REMIS', '03/11/2025', 'instructeur']);
  });

  it('refuse (409) un dossier déjà remis ou en brouillon, 404 s’il est inconnu', async () => {
    expect((await send('POST', '/api/dossiers/D-0006/remise', undefined, AUTH.instructeur)).status).toBe(409);
    expect((await send('POST', '/api/dossiers/D-0002/remise', undefined, AUTH.instructeur)).status).toBe(409);
    expect((await send('POST', '/api/dossiers/D-9999/remise', undefined, AUTH.instructeur)).status).toBe(404);
  });

  it('refuse une écriture sans l’en-tête du front (requête d’un autre site)', async () => {
    const r = await send('POST', '/api/dossiers/D-0009/remise', undefined, AUTH.instructeur, {});
    expect(r.status).toBe(403);
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0009')!.status).toBe('EN_INSTRUCTION');
  });
});

describe('accusé de remise', () => {
  it('relaie le document de l’archive sans jamais montrer le jeton au navigateur', async () => {
    const page = await (await get('/api/dossiers/D-0001')).text();
    expect(page).not.toContain('jeton-tres-secret');
    const r = await get('/accuse-de-remise?numero=D-0001');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/pdf');
    expect(r.headers.get('content-disposition')).toContain('accuse.pdf');
    expect(await r.text()).toBe('%PDF-faux');
    expect(r.url).not.toContain('jeton');
    expect(h.archiveRequests).toEqual(['/accuse-de-remise?jeton=jeton-tres-secret&numero=D-0001']);
  });

  it('n’existe que pour un dossier remis', async () => {
    expect((await get('/accuse-de-remise?numero=D-0002')).status).toBe(404);
    expect((await get('/accuse-de-remise?numero=D-9999')).status).toBe(404);
    expect((await get('/accuse-de-remise')).status).toBe(404);
    expect(h.archiveRequests).toEqual([]);
  });
});
