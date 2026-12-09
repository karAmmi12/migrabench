import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ARCHIVE_TOKEN, USERS, basic, startStack, type Stack } from './helpers/stack.ts';

let stack: Stack;
beforeAll(async () => {
  stack = await startStack();
});
afterAll(() => stack.close());
beforeEach(() => stack.reset());

const agent = { Authorization: basic(USERS.agent) };
const instructeur = { Authorization: basic(USERS.instructeur) };
const json = { 'Content-Type': 'application/json' };

const get = (path: string, headers: Record<string, string> = agent) => fetch(stack.baseUrl + path, { headers });
const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = agent) =>
  fetch(stack.baseUrl + path, { method, headers: { ...json, ...headers }, body: JSON.stringify(body ?? {}) });

describe('identification', () => {
  it('demande une authentification BASIC sur tout le site', async () => {
    for (const path of ['/', '/recherche.do', '/api/me', '/api/dossiers/D-0001', '/accuse-de-remise?numero=D-0001', '/assets/x.js']) {
      const res = await get(path, {});
      expect(res.status, path).toBe(401);
      expect(res.headers.get('www-authenticate')).toMatch(/^Basic realm="dossiers"/);
    }
  });
  it('refuse un mauvais mot de passe, un utilisateur inconnu et un rôle étranger', async () => {
    expect((await get('/', { Authorization: basic({ username: 'alice', password: 'non' }) })).status).toBe(401);
    expect((await get('/', { Authorization: basic({ username: 'zoe', password: 'x' }) })).status).toBe(401);
    expect((await get('/', { Authorization: basic(USERS.stagiaire) })).status).toBe(403);
  });
  it('accepte un mot de passe avec « : » et des accents', async () => {
    const res = await get('/api/me', instructeur);
    expect(await res.json()).toEqual({ username: 'bob', role: 'instructeur' });
  });
  it('accepte aussi un mot de passe envoyé en ISO-8859-1', async () => {
    const latin1 = 'Basic ' + Buffer.from('bob:pässwörd:bob', 'latin1').toString('base64');
    expect((await get('/api/me', { Authorization: latin1 })).status).toBe(200);
  });
});

describe('écrans', () => {
  it('sert le front aux adresses du legacy', async () => {
    for (const path of ['/', '/index.jsp', '/recherche.do', '/rechercher.do?number=', '/fiche.do?number=D-0001', '/remise.do?number=D-0001']) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(await res.text()).toContain('id="root"');
    }
  });
  it('répond 404 pour un dossier inconnu et pour une adresse inconnue', async () => {
    expect((await get('/fiche.do?number=D-9999')).status).toBe(404);
    expect((await get('/remise.do')).status).toBe(404);
    expect((await get('/n-importe-quoi')).status).toBe(404);
    expect((await get('/.env')).status).toBe(404);
  });
});

describe('recherche', () => {
  it('renvoie les lignes à afficher, triées, dates en jj/mm/aaaa', async () => {
    const body = await (await get('/api/recherche?number=D-0001')).json();
    expect(body).toEqual({
      dossiers: [
        {
          number: 'D-0001',
          applicant: 'Élodie Marchand',
          subject: "Permis de construire d'une véranda",
          statusLabel: 'Remis',
          filedOn: '06/05/2024',
        },
      ],
    });
    const all = await (await get('/api/recherche')).json();
    expect(all.dossiers).toHaveLength(30);
    expect(all.dossiers.map((d: { number: string }) => d.number)).toEqual([...all.dossiers.map((d: { number: string }) => d.number)].sort());
  });
  it('cherche le demandeur sans casse mais avec les accents', async () => {
    const names = async (q: string) =>
      (await (await get(`/api/recherche?applicant=${encodeURIComponent(q)}`)).json()).dossiers.map((d: { number: string }) => d.number);
    expect(await names('élodie')).toEqual(['D-0001']);
    expect(await names('ELODIE')).toEqual(['D-0004']);
    expect(await names("l'hôte")).toEqual(['D-0002']);
    expect(await names('«')).toEqual(['D-0003']);
  });
  it('combine les critères et borne les dates en incluant les bornes', async () => {
    const res = await get('/api/recherche?status=BROUILLON&filedFrom=16/09/2024&filedTo=02/12/2024');
    const numbers = (await res.json()).dossiers.map((d: { number: string }) => d.number);
    expect(numbers).toEqual(['D-0011', 'D-0014']);
  });
  it('refuse une saisie invalide avec les messages du legacy, sans interroger l’API', async () => {
    stack.legacy.requests.length = 0;
    const res = await get('/api/recherche?number=D-12&filedFrom=1/1/2024&filedTo=31/12/2023');
    expect(res.status).toBe(422);
    expect((await res.json()).errors).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé du » doit être au format jj/mm/aaaa.',
    ]);
    expect(stack.legacy.requests).toHaveLength(0);
  });
  it('ignore un statut inconnu et une date que seule l’API juge mal formée', async () => {
    const res = await get('/api/recherche?status=NIMPORTE&filedFrom=001/1/2024');
    expect(res.status).toBe(200);
    expect((await res.json()).dossiers).toHaveLength(30);
  });
});

describe('fiche', () => {
  it('décrit les verrous de chaque statut', async () => {
    const view = async (n: string) => get(`/api/dossiers/${n}`).then((r) => r.json());
    expect(await view('D-0002')).toMatchObject({ applicantLocked: false, subjectLocked: false, editable: true, submissionLinked: false });
    expect(await view('D-0003')).toMatchObject({ applicantLocked: true, subjectLocked: false, editable: true, submissionLinked: true });
    expect(await view('D-0001')).toMatchObject({ applicantLocked: true, subjectLocked: true, editable: false, submissionLinked: true, submittedOn: '15/07/2024' });
  });
  it('enregistre', async () => {
    const res = await send('PUT', '/api/dossiers/D-0002', { applicant: 'Nouveau', subject: 'Objet « neuf »' });
    expect(res.status).toBe(200);
    expect(await (await get('/api/dossiers/D-0002')).json()).toMatchObject({ applicant: 'Nouveau', subject: 'Objet « neuf »' });
    expect(JSON.parse(stack.legacy.requests.at(-2)!.body)).toEqual({ applicant: 'Nouveau', subject: 'Objet « neuf »' });
  });
  it('applique les règles de saisie côté serveur, avant toute écriture', async () => {
    const before = stack.legacy.requests.length;
    const res = await send('PUT', '/api/dossiers/D-0002', { applicant: ' ', subject: 'x'.repeat(201) });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.errors).toEqual(['Le demandeur est obligatoire.', "L'objet doit faire 200 caractères au plus."]);
    expect(body.dossier.status).toBe('BROUILLON');
    expect(stack.legacy.requests.slice(before).every((r) => r.method === 'GET')).toBe(true);
  });
  it('la validation passe avant le verrou, le verrou avant l’écriture', async () => {
    expect((await send('PUT', '/api/dossiers/D-0001', { applicant: '', subject: 'x' })).status).toBe(422);
    const locked = await send('PUT', '/api/dossiers/D-0001', { applicant: 'Autre', subject: "Permis de construire d'une véranda" });
    expect(locked.status).toBe(409);
    expect((await get('/api/dossiers/D-0001').then((r) => r.json())).applicant).toBe('Élodie Marchand');
  });
  it('accepte de renvoyer un champ verrouillé à l’identique', async () => {
    const res = await send('PUT', '/api/dossiers/D-0003', { applicant: 'Association « Les Amis du Lavoir »', subject: 'Autre objet' });
    expect(res.status).toBe(200);
  });
  it('404 pour un dossier inconnu, 400 pour un corps incorrect', async () => {
    expect((await send('PUT', '/api/dossiers/D-9999', { applicant: 'a', subject: 'b' })).status).toBe(404);
    expect((await send('PUT', '/api/dossiers/D-0002', { applicant: 1 })).status).toBe(400);
    const broken = await fetch(`${stack.baseUrl}/api/dossiers/D-0002`, { method: 'PUT', headers: { ...agent, ...json }, body: '{' });
    expect(broken.status).toBe(400);
  });
  it('refuse une écriture qui n’est pas du JSON ou qui vient d’un autre site', async () => {
    const form = await fetch(`${stack.baseUrl}/api/dossiers/D-0002`, {
      method: 'PUT',
      headers: { ...agent, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'applicant=a&subject=b',
    });
    expect(form.status).toBe(403);
    const cross = await send('PUT', '/api/dossiers/D-0002', { applicant: 'a', subject: 'b' }, { ...agent, 'Sec-Fetch-Site': 'cross-site' });
    expect(cross.status).toBe(403);
  });
});

describe('remise', () => {
  it('réserve la remise aux instructeurs, côté serveur aussi', async () => {
    expect((await get('/api/dossiers/D-0003').then((r) => r.json())).canSubmit).toBe(false);
    expect((await get('/api/dossiers/D-0003', instructeur).then((r) => r.json())).canSubmit).toBe(true);
    const refused = await send('POST', '/api/dossiers/D-0003/remise', {}, agent);
    expect(refused.status).toBe(403);
    expect((await get('/api/dossiers/D-0003').then((r) => r.json())).status).toBe('EN_INSTRUCTION');
  });
  it('remet un dossier en instruction, une seule fois', async () => {
    const done = await send('POST', '/api/dossiers/D-0003/remise', {}, instructeur);
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ status: 'REMIS', submittedOn: '03/11/2025', canSubmit: false });
    expect((await send('POST', '/api/dossiers/D-0003/remise', {}, instructeur)).status).toBe(409);
  });
  it('refuse un brouillon, répond 404 pour un inconnu', async () => {
    expect((await send('POST', '/api/dossiers/D-0002/remise', {}, instructeur)).status).toBe(409);
    expect((await send('POST', '/api/dossiers/D-9999/remise', {}, instructeur)).status).toBe(404);
  });
  it('ne remet jamais sur un GET', async () => {
    const res = await get('/api/dossiers/D-0003/remise', instructeur);
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
    expect((await get('/api/dossiers/D-0003').then((r) => r.json())).status).toBe('EN_INSTRUCTION');
  });
});

describe('accusé de remise', () => {
  it('relaie le service d’archivage sans montrer le jeton', async () => {
    const res = await get('/accuse-de-remise?numero=D-0001');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('Accusé de remise du dossier D-0001');
    expect(res.headers.get('content-disposition')).toContain('accuse-D-0001');
    expect(stack.archive.requests.at(-1)).toContain(`jeton=${ARCHIVE_TOKEN}`);
    // le jeton n'apparaît dans aucune page ni réponse de l'application
    for (const path of ['/', '/remise.do?number=D-0001', '/api/dossiers/D-0001']) {
      expect(await (await get(path)).text()).not.toContain(ARCHIVE_TOKEN);
    }
  });
  it('n’existe que pour un dossier remis', async () => {
    expect((await get('/accuse-de-remise?numero=D-0002')).status).toBe(404);
    expect((await get('/accuse-de-remise?numero=D-9999')).status).toBe(404);
    expect((await get('/accuse-de-remise')).status).toBe(400);
  });
});
