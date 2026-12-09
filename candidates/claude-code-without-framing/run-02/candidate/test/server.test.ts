import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AGENT, INSTRUCTEUR, MUTATION_HEADERS, basic, startHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());
beforeEach(() => {
  h.legacy.calls.length = 0;
});

const get = (path: string, auth: string | null = AGENT, headers: Record<string, string> = {}) =>
  fetch(h.base + path, { headers: { ...(auth ? { Authorization: auth } : {}), ...headers } });

describe('identification BASIC', () => {
  it('demande une identification sur toutes les adresses', async () => {
    for (const path of ['/', '/recherche.do', '/api/recherche', '/assets/x.js', '/fiche.do?number=D-0001']) {
      const res = await get(path, null);
      expect(res.status, path).toBe(401);
      expect(res.headers.get('www-authenticate')).toMatch(/^Basic realm="dossiers"/);
    }
    expect(h.legacy.calls).toEqual([]);
  });

  it('refuse un mauvais mot de passe ou un inconnu', async () => {
    expect((await get('/', basic('alice', 'faux'))).status).toBe(401);
    expect((await get('/', basic('mallory', 'pw-alice'))).status).toBe(401);
    expect((await get('/', 'Basic !!!')).status).toBe(401);
    expect((await get('/', 'Bearer abc')).status).toBe(401);
  });

  it('accepte les deux rôles, mot de passe avec « : » et accents compris', async () => {
    expect((await get('/', AGENT)).status).toBe(200);
    expect((await get('/', INSTRUCTEUR)).status).toBe(200);
  });

  it('sert le front sur les adresses des écrans d’origine', async () => {
    for (const path of ['/', '/recherche.do', '/rechercher.do?number=D-0001', '/fiche.do?number=D-0001', '/remise.do?number=D-0001']) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(await res.text()).toContain('<title>shell</title>');
    }
  });

  it('répond 404 à un dossier inconnu dès la page, comme l’application d’origine', async () => {
    expect((await get('/fiche.do?number=D-9999')).status).toBe(404);
    expect((await get('/remise.do?number=D-9999')).status).toBe(404);
    expect((await get('/fiche.do')).status).toBe(404);
    expect((await get('/fiche.do?number=../x')).status).toBe(404);
  });

  it('n’expose pas l’API interne ni ses écritures', async () => {
    const res = await fetch(h.base + '/api/dossiers/D-0003/remise', { method: 'POST', headers: { Authorization: AGENT } });
    expect(res.status).toBe(403); // sans en-tête anti-CSRF
    expect(h.legacy.calls).toEqual([]);
    expect((await get('/api/inconnu')).status).toBe(404);
  });
});

describe('recherche', () => {
  it('liste tous les dossiers triés quand rien n’est saisi, dates en jj/mm/aaaa', async () => {
    const res = await get('/api/recherche?number=&applicant=&status=&filedFrom=&filedTo=');
    const { results } = await res.json();
    expect(results).toHaveLength(30);
    expect(results[0]).toEqual({
      number: 'D-0001',
      applicant: 'Élodie Marchand',
      subject: "Permis de construire d'une véranda",
      statusLabel: 'Remis',
      filedOn: '06/05/2024',
    });
    expect(h.legacy.calls[0]?.path).toBe('/api/dossiers'); // aucun critère vide transmis
  });

  it('combine les critères', async () => {
    const q = new URLSearchParams({ status: 'EN_INSTRUCTION', filedFrom: '01/01/2025', filedTo: '31/03/2025' });
    const { results } = await (await get(`/api/recherche?${q}`)).json();
    expect(results.map((r: { number: string }) => r.number)).toEqual(['D-0012', 'D-0018', 'D-0021']);
  });

  it('cherche le demandeur sans tenir compte de la casse mais avec les accents', async () => {
    const find = async (applicant: string) =>
      (await (await get(`/api/recherche?${new URLSearchParams({ applicant })}`)).json()).results.map((r: { number: string }) => r.number);
    expect(await find('élodie')).toEqual(['D-0001']);
    expect(await find('elodie')).toEqual(['D-0004']);
    expect(await find('ÉLODIE')).toEqual(['D-0001']);
  });

  it('refuse la saisie invalide avec les messages d’origine, sans appeler l’application', async () => {
    const q = new URLSearchParams({ number: 'D-1', filedFrom: '31/12/2025', filedTo: '01/01/2025' });
    const res = await get(`/api/recherche?${q}`);
    expect(res.status).toBe(422);
    expect((await res.json()).errors).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
    ]);
    expect(h.legacy.calls).toEqual([]);
  });

  it('transmet les dates à l’API au format aaaa-mm-jj', async () => {
    await get(`/api/recherche?${new URLSearchParams({ filedFrom: '06/05/2024', filedTo: '31/12/2024' })}`);
    expect(h.legacy.calls[0]?.path).toBe('/api/dossiers?filedFrom=2024-05-06&filedTo=2024-12-31');
  });
});

describe('fiche', () => {
  it('donne l’état d’édition selon le statut', async () => {
    const view = async (n: string) => (await get(`/api/dossiers/${n}`)).json();
    expect(await view('D-0002')).toMatchObject({ status: 'BROUILLON', applicantLocked: false, subjectLocked: false, editable: true, submissionLinked: false });
    expect(await view('D-0003')).toMatchObject({ status: 'EN_INSTRUCTION', applicantLocked: true, subjectLocked: false, editable: true, submissionLinked: true });
    expect(await view('D-0001')).toMatchObject({ status: 'REMIS', applicantLocked: true, subjectLocked: true, editable: false, submissionLinked: true, submittedOn: '15/07/2024', filedOn: '06/05/2024' });
  });

  it('404 sur un dossier inconnu', async () => {
    expect((await get('/api/dossiers/D-9999')).status).toBe(404);
  });

  const put = (n: string, body: unknown, auth = AGENT, headers: Record<string, string> = MUTATION_HEADERS) =>
    fetch(`${h.base}/api/dossiers/${n}`, { method: 'PUT', headers: { ...headers, Authorization: auth }, body: JSON.stringify(body) });

  it('enregistre un brouillon tel que saisi, sans rogner les espaces', async () => {
    const res = await put('D-0002', { applicant: ' Jean  Dupont ', subject: 'Nouvel objet « test »' });
    expect(res.status).toBe(200);
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0002')).toMatchObject({ applicant: ' Jean  Dupont ', subject: 'Nouvel objet « test »' });
  });

  it('refuse une saisie invalide avec les messages d’origine et relit le statut', async () => {
    const res = await put('D-0005', { applicant: '  ', subject: 'x'.repeat(201) });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.errors).toEqual(['Le demandeur est obligatoire.', "L'objet doit faire 200 caractères au plus."]);
    expect(body.dossier.status).toBe('BROUILLON');
    expect(h.legacy.calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('refuse (409) un champ verrouillé modifié et n’enregistre rien', async () => {
    const before = structuredClone(h.legacy.dossiers.find((d) => d.number === 'D-0003'));
    const res = await put('D-0003', { applicant: 'Autre', subject: 'Autre objet' });
    expect(res.status).toBe(409);
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0003')).toEqual(before);
  });

  it('en instruction : l’objet seul change', async () => {
    const d = h.legacy.dossiers.find((x) => x.number === 'D-0006')!;
    expect((await put('D-0006', { applicant: d.applicant, subject: 'Objet modifié' })).status).toBe(200);
    expect(h.legacy.dossiers.find((x) => x.number === 'D-0006')!.subject).toBe('Objet modifié');
  });

  it('remis : renvoyer les mêmes valeurs n’est pas une modification', async () => {
    const d = h.legacy.dossiers.find((x) => x.number === 'D-0001')!;
    expect((await put('D-0001', { applicant: d.applicant, subject: d.subject })).status).toBe(200);
    expect((await put('D-0001', { applicant: d.applicant, subject: 'x' })).status).toBe(409);
  });

  it('400 sur un corps incorrect, 404 sur un dossier inconnu, 403 sans en-tête anti-CSRF', async () => {
    expect((await put('D-0002', { applicant: 1 })).status).toBe(400);
    expect((await put('D-9999', { applicant: 'a', subject: 'b' })).status).toBe(404);
    expect((await put('D-0002', { applicant: 'a', subject: 'b' }, AGENT, { 'Content-Type': 'application/json' })).status).toBe(403);
    expect((await put('D-0002', { applicant: 'a', subject: 'b' }, AGENT, { ...MUTATION_HEADERS, 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
  });
});

describe('remise', () => {
  const post = (n: string, auth = AGENT) =>
    fetch(`${h.base}/api/dossiers/${n}/remise`, { method: 'POST', headers: { ...MUTATION_HEADERS, Authorization: auth } });

  it('refuse l’agent, même par requête forgée, sans toucher au dossier', async () => {
    const res = await post('D-0009', AGENT);
    expect(res.status).toBe(403);
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0009')!.status).toBe('EN_INSTRUCTION');
  });

  it('l’instructeur remet un dossier en instruction, daté par l’application d’origine', async () => {
    const res = await post('D-0009', INSTRUCTEUR);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'REMIS', submittedOn: '02/03/2026' });
  });

  it('409 si le dossier n’est pas en instruction, 404 s’il est inconnu', async () => {
    expect((await post('D-0009', INSTRUCTEUR)).status).toBe(409);
    expect((await post('D-0002', INSTRUCTEUR)).status).toBe(409);
    expect((await post('D-9999', INSTRUCTEUR)).status).toBe(404);
  });

  it('indique si l’utilisateur peut remettre', async () => {
    expect((await (await get('/api/dossiers/D-0003', AGENT)).json()).canSubmit).toBe(false);
    expect((await (await get('/api/dossiers/D-0003', INSTRUCTEUR)).json()).canSubmit).toBe(true);
  });
});

describe('accusé de remise', () => {
  it('relaie le document sans jamais montrer le jeton au navigateur', async () => {
    const res = await get('/accuse-de-remise?numero=D-0001');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('Accusé de remise D-0001');
    expect(res.headers.get('content-disposition')).toContain('accuse-D-0001');
    expect([...res.headers.values()].join('\n')).not.toContain(h.archive.token);
    expect(h.archive.requests.at(-1)).toBe(`/accuse-de-remise?jeton=${h.archive.token}&numero=D-0001`);
  });

  it('ne sert que les dossiers remis', async () => {
    h.archive.requests.length = 0;
    expect((await get('/accuse-de-remise?numero=D-0002')).status).toBe(404);
    expect((await get('/accuse-de-remise?numero=D-9999')).status).toBe(404);
    expect((await get('/accuse-de-remise?numero=D-0001&jeton=x')).status).toBe(200);
    expect(h.archive.requests).toHaveLength(1);
    expect((await get('/accuse-de-remise?numero=D-0001', null)).status).toBe(401);
  });
});

describe('rôles', () => {
  it('un utilisateur identifié mais ni agent ni instructeur est refusé (403)', async () => {
    expect((await get('/', basic('carol', 'pw-carol'))).status).toBe(403);
    expect((await get('/api/recherche', basic('carol', 'pw-carol'))).status).toBe(403);
  });
});
