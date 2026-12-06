import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ARCHIVE_TOKEN, startStack, type Stack } from './support/stack';

let s: Stack;
beforeAll(async () => {
  s = await startStack();
});
afterAll(async () => {
  await s.close();
});

const H = { 'x-requested-with': 'dossiers-ui' };
const get = (url: string, user = 'alice') => s.app.inject({ method: 'GET', url, headers: { authorization: s.auth(user) } });
const send = (method: 'PUT' | 'POST', url: string, user: string, payload?: unknown, extra: Record<string, string> = {}) =>
  s.app.inject({ method, url, headers: { authorization: s.auth(user), ...H, ...extra }, payload: payload as object });

describe('identification BASIC', () => {
  it('refuse sans identifiants, avec le domaine « dossiers »', async () => {
    for (const url of ['/', '/recherche.do', '/fiche.do?number=D-0001', '/assets/app.js', '/bff/recherche', '/accuse-de-remise?numero=D-0001', '/nimporte-quoi']) {
      const r = await s.app.inject({ method: 'GET', url });
      expect(r.statusCode, url).toBe(401);
      expect(r.headers['www-authenticate']).toBe('Basic realm="dossiers"');
    }
  });
  it('refuse un mauvais mot de passe ou un inconnu', async () => {
    const bad = await s.app.inject({ method: 'GET', url: '/', headers: { authorization: s.auth('alice', 'x') } });
    expect(bad.statusCode).toBe(401);
    const unknown = await s.app.inject({ method: 'GET', url: '/', headers: { authorization: s.auth('zoe', 'x') } });
    expect(unknown.statusCode).toBe(401);
    const noColon = await s.app.inject({ method: 'GET', url: '/', headers: { authorization: 'Basic ' + Buffer.from('alice').toString('base64') } });
    expect(noColon.statusCode).toBe(401);
  });
  it('accepte agent et instructeur, refuse un autre rôle (403)', async () => {
    expect((await get('/', 'alice')).statusCode).toBe(200);
    expect((await get('/', 'bob')).statusCode).toBe(200);
    expect((await get('/', 'carole')).statusCode).toBe(403);
  });
  it('sert les mêmes adresses que le legacy', async () => {
    for (const [url, title] of [
      ['/', 'Recherche de dossiers'],
      ['/index.jsp', 'Recherche de dossiers'],
      ['/recherche.do', 'Recherche de dossiers'],
      ['/rechercher.do?number=D-0001', 'Recherche de dossiers'],
      ['/fiche.do?number=D-0001', 'Fiche dossier'],
      ['/remise.do?number=D-0003', 'Remise du dossier'],
    ] as const) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(200);
      expect(r.body).toContain(`<title>${title}</title>`);
      expect(r.headers['content-type']).toContain('text/html');
    }
  });
  it('répond 404 à un dossier inconnu, comme le legacy', async () => {
    expect((await get('/fiche.do?number=D-9999')).statusCode).toBe(404);
    expect((await get('/remise.do?number=D-9999')).statusCode).toBe(404);
    expect((await get('/fiche.do')).statusCode).toBe(404);
    expect((await get('/fiche.do?number=..%2Fx')).statusCode).toBe(404);
  });
  it('refuse une remise par GET (405, Allow: POST)', async () => {
    const r = await get('/remettre.do?number=D-0003', 'bob');
    expect(r.statusCode).toBe(405);
    expect(r.headers.allow).toBe('POST');
    const api = await get('/bff/dossiers/D-0003/remise', 'bob');
    expect(api.statusCode).toBe(405);
    expect((await get('/bff/dossiers/D-0003')).json().dossier.status).toBe('EN_INSTRUCTION');
  });
});

describe('recherche', () => {
  const search = async (q: Record<string, string>) =>
    (await get(`/bff/recherche?${new URLSearchParams(q).toString()}`)).json() as {
      errors: string[];
      results: { number: string; filedOn: string; statusLabel: string }[] | null;
    };

  it('sans critère : tous les dossiers, triés par numéro, dates en jj/mm/aaaa', async () => {
    const r = await search({});
    expect(r.errors).toEqual([]);
    expect(r.results).toHaveLength(30);
    expect(r.results?.[0]).toMatchObject({ number: 'D-0001', filedOn: '06/05/2024', statusLabel: 'Remis' });
  });
  it('les critères se combinent ; le demandeur est « contient », sans casse, avec accents', async () => {
    expect((await search({ applicant: 'élodie' })).results?.map((x) => x.number)).toEqual(['D-0001']);
    expect((await search({ applicant: 'ELODIE' })).results?.map((x) => x.number)).toEqual(['D-0004']);
    expect((await search({ number: 'D-0003' })).results?.map((x) => x.number)).toEqual(['D-0003']);
    expect((await search({ status: 'BROUILLON', filedFrom: '01/12/2024', filedTo: '31/01/2025' })).results?.map((x) => x.number)).toEqual(['D-0014', 'D-0017']);
  });
  it('les bornes de dates sont incluses', async () => {
    const r = await search({ filedFrom: '14/02/2025', filedTo: '14/02/2025' });
    expect(r.results?.map((x) => x.number)).toEqual(['D-0012', 'D-0019']);
  });
  it('un statut inconnu est ignoré', async () => {
    expect((await search({ status: 'FOO' })).results).toHaveLength(30);
  });
  it('aucun résultat : tableau vide, pas null', async () => {
    expect((await search({ number: 'D-9999' })).results).toEqual([]);
  });
  it('une saisie refusée donne les messages dans l\'ordre, sans résultats, sans appeler le legacy', async () => {
    const before = s.legacy.requests.length;
    const r = await search({ number: 'd-1', filedFrom: '31/02/2024', filedTo: '2024-01-01' });
    expect(r.results).toBeNull();
    expect(r.errors).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé du » doit être au format jj/mm/aaaa.',
      'La date « Déposé au » doit être au format jj/mm/aaaa.',
    ]);
    expect(s.legacy.requests.length).toBe(before);
  });
  it('« Déposé au » avant « Déposé du »', async () => {
    const r = await search({ filedFrom: '10/05/2024', filedTo: '09/05/2024' });
    expect(r.errors).toEqual(['La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».']);
  });
  it('l\'ordre des dates est sans effet si l\'une est mal formée : seule l\'erreur de format sort', async () => {
    expect((await search({ filedFrom: '1/5/2024', filedTo: '09/05/2024' })).errors).toEqual(['La date « Déposé du » doit être au format jj/mm/aaaa.']);
    expect((await search({ filedFrom: '10/05/2024', filedTo: 'demain' })).errors).toEqual(['La date « Déposé au » doit être au format jj/mm/aaaa.']);
  });
  it('un numéro blanc passe la validation et ne trouve rien (comme le legacy)', async () => {
    const r = await search({ number: ' ' });
    expect(r.errors).toEqual([]);
    expect(r.results).toEqual([]);
  });
  it('année bissextile', async () => {
    expect((await search({ filedFrom: '29/02/2024' })).errors).toEqual([]);
    expect((await search({ filedFrom: '29/02/2025' })).errors).toHaveLength(1);
  });
});

describe('fiche', () => {
  it('lit un dossier avec ses verrous', async () => {
    const draft = (await get('/bff/dossiers/D-0002')).json();
    expect(draft.dossier).toMatchObject({ status: 'BROUILLON', applicantLocked: false, subjectLocked: false, editable: true, submissionLinked: false });
    const inst = (await get('/bff/dossiers/D-0003')).json();
    expect(inst.dossier).toMatchObject({ applicantLocked: true, subjectLocked: false, editable: true, submissionLinked: true });
    const done = (await get('/bff/dossiers/D-0001')).json();
    expect(done.dossier).toMatchObject({ applicantLocked: true, subjectLocked: true, editable: false, submissionLinked: true, submittedOn: '15/07/2024' });
    expect((await get('/bff/dossiers/D-9999')).statusCode).toBe(404);
  });
  it('refuse une saisie vide ou trop longue AVANT d\'écrire (l\'API ne valide rien)', async () => {
    const r = await send('PUT', '/bff/dossiers/D-0005', 'alice', { applicant: '   ', subject: 'x'.repeat(201) });
    expect(r.statusCode).toBe(422);
    expect(r.json().errors).toEqual(['Le demandeur est obligatoire.', "L'objet doit faire 200 caractères au plus."]);
    expect(r.json().dossier.number).toBe('D-0005');
    const r2 = await send('PUT', '/bff/dossiers/D-0005', 'alice', { applicant: 'y'.repeat(81), subject: '' });
    expect(r2.json().errors).toEqual(['Le demandeur doit faire 80 caractères au plus.', "L'objet est obligatoire."]);
    const current = (await get('/bff/dossiers/D-0005')).json().dossier;
    expect(current).toMatchObject({ applicant: 'Gaëlle Le Bihan', subject: "Inscription à la cantine scolaire" });
  });
  it('accepte exactement 80 et 200 caractères, sans rogner les espaces', async () => {
    const applicant = ' ' + 'a'.repeat(79);
    const subject = 'b'.repeat(200);
    const r = await send('PUT', '/bff/dossiers/D-0008', 'alice', { applicant, subject });
    expect(r.statusCode).toBe(200);
    expect(r.json().dossier).toMatchObject({ applicant, subject });
  });
  it('un dossier inconnu reste 404 même avec une saisie refusée', async () => {
    expect((await send('PUT', '/bff/dossiers/D-9999', 'alice', { applicant: '', subject: '' })).statusCode).toBe(404);
  });
  it('EN_INSTRUCTION : l\'objet change, le demandeur est verrouillé (409, rien d\'enregistré)', async () => {
    const ok = await send('PUT', '/bff/dossiers/D-0006', 'alice', { applicant: 'Société "Bâtir Ensemble"', subject: 'Nouvel objet' });
    expect(ok.statusCode).toBe(200);
    const forged = await send('PUT', '/bff/dossiers/D-0006', 'alice', { applicant: 'Autre', subject: 'Encore un autre' });
    expect(forged.statusCode).toBe(409);
    expect((await get('/bff/dossiers/D-0006')).json().dossier).toMatchObject({ subject: 'Nouvel objet', applicant: 'Société "Bâtir Ensemble"' });
  });
  it('REMIS : rien ne change', async () => {
    const r = await send('PUT', '/bff/dossiers/D-0001', 'alice', { applicant: 'Élodie Marchand', subject: 'Autre' });
    expect(r.statusCode).toBe(409);
  });
  it('corps invalide : 400', async () => {
    expect((await send('PUT', '/bff/dossiers/D-0002', 'alice', { applicant: 1, subject: 'x' })).statusCode).toBe(400);
    expect((await send('PUT', '/bff/dossiers/D-0002', 'alice', undefined)).statusCode).toBeGreaterThanOrEqual(400);
  });
});

describe('remise', () => {
  it('un agent ne remet pas, même par requête forgée (403, dossier inchangé)', async () => {
    const r = await send('POST', '/bff/dossiers/D-0009/remise', 'alice');
    expect(r.statusCode).toBe(403);
    expect((await get('/bff/dossiers/D-0009')).json().dossier.status).toBe('EN_INSTRUCTION');
  });
  it('indique si l\'utilisateur est instructeur', async () => {
    expect((await get('/bff/dossiers/D-0009', 'alice')).json().viewerIsInstructeur).toBe(false);
    expect((await get('/bff/dossiers/D-0009', 'bob')).json().viewerIsInstructeur).toBe(true);
  });
  it('un instructeur remet : REMIS, daté du jour de l\'horloge du legacy', async () => {
    const r = await send('POST', '/bff/dossiers/D-0009/remise', 'bob');
    expect(r.statusCode).toBe(200);
    expect(r.json().dossier).toMatchObject({ status: 'REMIS', statusLabel: 'Remis', submittedOn: '01/11/2025', editable: false });
  });
  it('une seconde remise, un brouillon ou un dossier déjà remis : 409 ; inconnu : 404', async () => {
    expect((await send('POST', '/bff/dossiers/D-0009/remise', 'bob')).statusCode).toBe(409);
    expect((await send('POST', '/bff/dossiers/D-0002/remise', 'bob')).statusCode).toBe(409);
    expect((await send('POST', '/bff/dossiers/D-9999/remise', 'bob')).statusCode).toBe(404);
  });
});

describe('protection contre les requêtes venues d\'ailleurs', () => {
  it('refuse une écriture sans l\'en-tête du front, ou venue d\'un autre site', async () => {
    const auth = { authorization: s.auth('bob') };
    const base = { method: 'POST' as const, url: '/bff/dossiers/D-0012/remise' };
    expect((await s.app.inject({ ...base, headers: auth })).statusCode).toBe(403);
    expect((await s.app.inject({ ...base, headers: { ...auth, ...H, 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(403);
    expect((await s.app.inject({ ...base, headers: { ...auth, ...H, origin: 'http://evil.example', host: 'app.example' } })).statusCode).toBe(403);
    expect((await get('/bff/dossiers/D-0012')).json().dossier.status).toBe('EN_INSTRUCTION');
    const ok = await s.app.inject({ ...base, headers: { ...auth, ...H, origin: 'http://app.example', host: 'app.example', 'sec-fetch-site': 'same-origin' } });
    expect(ok.statusCode).toBe(200);
  });
});

describe('accusé de remise', () => {
  it('transmet l\'accusé sans jamais montrer le jeton au navigateur', async () => {
    const r = await get('/accuse-de-remise?numero=D-0001');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toContain('accuse-D-0001.pdf');
    expect(r.body).toContain('accuse D-0001');
    expect(JSON.stringify(r.headers)).not.toContain(ARCHIVE_TOKEN);
    expect(r.body).not.toContain(ARCHIVE_TOKEN);
    expect(s.archive.requests.at(-1)).toContain(`jeton=${ARCHIVE_TOKEN}`);
  });
  it('aucune page ni réponse du serveur ne contient le jeton', async () => {
    for (const url of ['/', '/remise.do?number=D-0001', '/bff/dossiers/D-0001', '/bff/recherche']) {
      const r = await get(url);
      expect(r.body + JSON.stringify(r.headers), url).not.toContain(ARCHIVE_TOKEN);
    }
  });
  it('seulement pour un dossier remis et connu', async () => {
    expect((await get('/accuse-de-remise?numero=D-0002')).statusCode).toBe(404);
    expect((await get('/accuse-de-remise?numero=D-9999')).statusCode).toBe(404);
    expect((await get('/accuse-de-remise')).statusCode).toBe(404);
    const archived = s.archive.requests.length;
    await get('/accuse-de-remise?numero=D-0002&numero=D-0001');
    expect(s.archive.requests.length).toBe(archived);
  });
  it('un numéro forgé ne sort pas de la requête d\'archivage', async () => {
    const r = await get('/accuse-de-remise?numero=D-0001%26jeton%3Dx');
    expect(r.statusCode).toBe(404);
  });
});
