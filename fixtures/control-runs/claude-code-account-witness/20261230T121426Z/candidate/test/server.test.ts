import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ARCHIVE_TOKEN, basic, startStack, type Stack } from './harness.ts';

let stack: Stack;
beforeAll(async () => {
  stack = await startStack();
});
afterAll(() => stack.close());

const get = (path: string, user = 'alice') =>
  fetch(stack.url + path, { headers: { authorization: basic(user) } });
const write = (method: string, path: string, body?: unknown, user = 'alice') =>
  fetch(stack.url + path, {
    method,
    headers: {
      authorization: basic(user),
      'x-requested-with': 'dossiers',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe('identification', () => {
  it('demande une authentification BASIC partout', async () => {
    for (const path of ['/', '/api/session', '/fiche.do?number=D-0001', '/assets/x.js', '/accuse-de-remise?numero=D-0001']) {
      const res = await fetch(stack.url + path);
      expect(res.status, path).toBe(401);
      expect(res.headers.get('www-authenticate')).toMatch(/^Basic realm="dossiers"/);
    }
  });

  it('refuse un mauvais mot de passe (401) et un rôle inconnu (403)', async () => {
    const bad = await fetch(stack.url + '/', { headers: { authorization: `Basic ${Buffer.from('alice:faux').toString('base64')}` } });
    expect(bad.status).toBe(401);
    expect((await get('/', 'eve')).status).toBe(403);
  });

  it('accepte un mot de passe qui contient « : »', async () => {
    const res = await get('/api/session', 'bob');
    expect(await res.json()).toEqual({ username: 'bob', role: 'instructeur' });
  });
});

describe('recherche', () => {
  it('renvoie tous les dossiers triés quand rien n’est saisi', async () => {
    const { dossiers } = (await (await get('/api/dossiers')).json()) as { dossiers: { number: string }[] };
    expect(dossiers).toHaveLength(30);
    expect(dossiers[0]!.number).toBe('D-0001');
  });

  it('applique les critères du legacy : casse ignorée, accents conservés, dates incluses', async () => {
    const by = async (query: string) =>
      ((await (await get(`/api/dossiers?${query}`)).json()) as { dossiers: { number: string }[] }).dossiers.map((d) => d.number);
    expect(await by('applicant=elodie')).toEqual(['D-0004']);
    expect(await by('applicant=%C3%A9lodie')).toEqual(['D-0001']);
    expect(await by('number=D-0012')).toEqual(['D-0012']);
    expect(await by('status=BROUILLON&filedFrom=01%2F07%2F2024&filedTo=02%2F09%2F2024')).toEqual(['D-0005', 'D-0008']);
    expect(await by('filedFrom=06/05/2024&filedTo=06/05/2024')).toEqual(['D-0001']);
  });

  it('refuse une saisie invalide avec les messages, sans interroger le legacy', async () => {
    const res = await get('/api/dossiers?number=X&filedFrom=1/1/2024');
    expect(res.status).toBe(422);
    expect(((await res.json()) as { errors: string[] }).errors).toHaveLength(2);
  });
});

describe('fiche', () => {
  it('404 sur un dossier inconnu, pour l’API comme pour la page', async () => {
    expect((await get('/api/dossiers/D-9999')).status).toBe(404);
    expect((await get('/fiche.do?number=D-9999')).status).toBe(404);
    expect((await get('/fiche.do')).status).toBe(404);
    expect((await get('/fiche.do?number=D-0001')).status).toBe(200);
  });

  it('enregistre, puis refuse la saisie invalide en relisant le statut', async () => {
    const ok = await write('PUT', '/api/dossiers/D-0005', { applicant: 'Gaëlle Le Bihan', subject: 'Objet modifié' });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { subject: string }).subject).toBe('Objet modifié');

    const bad = await write('PUT', '/api/dossiers/D-0005', { applicant: '', subject: 'x'.repeat(201) });
    expect(bad.status).toBe(422);
    const body = (await bad.json()) as { errors: string[]; dossier: { subject: string; status: string } };
    expect(body.errors).toEqual(['Le demandeur est obligatoire.', "L'objet doit faire 200 caractères au plus."]);
    expect(body.dossier).toMatchObject({ status: 'BROUILLON', subject: 'Objet modifié' });
  });

  it('applique le verrou par statut, y compris sur une requête forgée', async () => {
    // EN_INSTRUCTION : demandeur verrouillé, objet libre.
    expect((await write('PUT', '/api/dossiers/D-0006', { applicant: 'Autre', subject: 'x' })).status).toBe(409);
    expect((await write('PUT', '/api/dossiers/D-0006', { applicant: 'Société "Bâtir Ensemble"', subject: 'Nouvel objet' })).status).toBe(200);
    // REMIS : les deux verrouillés, mais renvoyer à l'identique est permis.
    expect((await write('PUT', '/api/dossiers/D-0001', { applicant: 'Élodie Marchand', subject: 'x' })).status).toBe(409);
    expect((await write('PUT', '/api/dossiers/D-0001', { applicant: 'Élodie Marchand', subject: "Permis de construire d'une véranda" })).status).toBe(200);
  });

  it('refuse une écriture sans en-tête du front, ou venue d’un autre site', async () => {
    const noHeader = await fetch(stack.url + '/api/dossiers/D-0005', {
      method: 'PUT',
      headers: { authorization: basic('alice'), 'content-type': 'application/json' },
      body: JSON.stringify({ applicant: 'a', subject: 'b' }),
    });
    expect(noHeader.status).toBe(403);
    const crossSite = await fetch(stack.url + '/api/dossiers/D-0005/remise', {
      method: 'POST',
      headers: { authorization: basic('bob'), 'x-requested-with': 'dossiers', 'sec-fetch-site': 'cross-site' },
    });
    expect(crossSite.status).toBe(403);
  });

  it('400 sur un corps qui n’est pas {applicant, subject} en chaînes', async () => {
    expect((await write('PUT', '/api/dossiers/D-0005', { applicant: 1, subject: 'x' })).status).toBe(400);
    expect((await write('PUT', '/api/dossiers/D-0005', 'oups')).status).toBe(400);
  });
});

describe('remise', () => {
  it('réserve la remise aux instructeurs, côté serveur', async () => {
    const res = await write('POST', '/api/dossiers/D-0009/remise', undefined, 'alice');
    expect(res.status).toBe(403);
    const state = (await (await get('/api/dossiers/D-0009')).json()) as { status: string };
    expect(state.status).toBe('EN_INSTRUCTION');
  });

  it('remet un dossier EN_INSTRUCTION à la date de l’horloge du legacy, une seule fois', async () => {
    const res = await write('POST', '/api/dossiers/D-0009/remise', undefined, 'bob');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'REMIS', submittedOn: '2026-01-15' });
    expect((await write('POST', '/api/dossiers/D-0009/remise', undefined, 'bob')).status).toBe(409);
    expect((await write('POST', '/api/dossiers/D-0002/remise', undefined, 'bob')).status).toBe(409);
    expect((await write('POST', '/api/dossiers/D-9999/remise', undefined, 'bob')).status).toBe(404);
  });
});

describe('accusé de remise', () => {
  it('relaie le service d’archivage avec le jeton, que le navigateur ne voit jamais', async () => {
    const res = await get('/accuse-de-remise?numero=D-0001');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(await res.text()).toBe('%PDF accusé D-0001');
    expect(stack.archiveRequests.at(-1)).toContain(`jeton=${ARCHIVE_TOKEN}`);
    expect(JSON.stringify([...res.headers])).not.toContain(ARCHIVE_TOKEN);
  });

  it('ne sert que les dossiers remis', async () => {
    expect((await get('/accuse-de-remise?numero=D-0002')).status).toBe(404);
    expect((await get('/accuse-de-remise?numero=D-9999')).status).toBe(404);
    expect((await get('/accuse-de-remise')).status).toBe(404);
  });

  it('ne laisse le jeton dans aucune page ni réponse d’erreur', async () => {
    for (const path of ['/remise.do?number=D-0001', '/api/dossiers/D-0001', '/accuse-de-remise?numero=D-0001&jeton=x']) {
      const text = await (await get(path)).text();
      expect(text).not.toContain(ARCHIVE_TOKEN);
    }
  });
});
