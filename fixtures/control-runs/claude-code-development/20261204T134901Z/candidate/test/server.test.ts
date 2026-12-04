import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FROZEN_DATE } from './helpers/fakeLegacy';
import { ALICE, ARCHIVE_TOKEN, BOB, Harness, basic } from './helpers/harness';

const h = new Harness();
beforeAll(() => h.start());
afterAll(() => h.stop());
beforeEach(() => h.reset());

const WRITE = { 'x-requested-with': 'fetch' };

function get(path: string, auth: string | null = ALICE, headers: Record<string, string> = {}) {
  return fetch(h.base + path, {
    headers: { ...(auth ? { authorization: auth } : {}), ...headers },
    redirect: 'manual',
  });
}

function send(
  method: string,
  path: string,
  body: unknown,
  auth: string | null = ALICE,
  headers: Record<string, string> = WRITE,
) {
  return fetch(h.base + path, {
    method,
    headers: {
      ...(auth ? { authorization: auth } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('identification', () => {
  it('demande une authentification BASIC sans écran de connexion', async () => {
    const res = await get('/', null);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe('Basic realm="dossiers"');
  });

  it('refuse un mauvais mot de passe, un inconnu et un en-tête mal formé', async () => {
    expect((await get('/', basic('alice', 'faux'))).status).toBe(401);
    expect((await get('/', basic('zoe', 'pw-alice'))).status).toBe(401);
    expect((await get('/', 'Basic !!!')).status).toBe(401);
    expect((await get('/', 'Bearer abc')).status).toBe(401);
  });

  it('protège aussi les données, les assets et l’accusé', async () => {
    for (const path of ['/bff/recherche', '/bff/dossiers/D-0001', '/assets/app.js', '/accuse-de-remise?numero=D-0001', '/fiche.do?number=D-0001']) {
      expect((await get(path, null)).status, path).toBe(401);
    }
  });

  it('refuse un utilisateur dont le rôle est inconnu', async () => {
    expect((await get('/', basic('carol', 'pw-carol'))).status).toBe(403);
  });

  it('accepte un mot de passe avec des accents et des deux-points', async () => {
    expect((await get('/', BOB)).status).toBe(200);
  });
});

describe('pages', () => {
  it('sert le front aux adresses de l’application actuelle', async () => {
    for (const path of ['/', '/index.jsp', '/recherche.do', '/rechercher.do', '/rechercher.do?number=D-0001', '/fiche.do?number=D-0001', '/remise.do?number=D-0003']) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(await res.text()).toContain('SHELL');
    }
  });

  it('répond 404 pour un dossier inconnu, comme avant', async () => {
    expect((await get('/fiche.do?number=D-9999')).status).toBe(404);
    expect((await get('/remise.do?number=D-9999')).status).toBe(404);
    expect((await get('/fiche.do')).status).toBe(404);
  });

  it("n'envoie pas à l'API interne un numéro qui manipule le chemin", async () => {
    for (const n of ['..', '../x', 'D-0001/remise', '%2e%2e', 'a b']) {
      expect((await get(`/fiche.do?number=${encodeURIComponent(n)}`)).status, n).toBe(404);
      expect((await get(`/bff/dossiers/${encodeURIComponent(n)}`)).status, n).toBe(404);
    }
    expect(h.legacy.requests).toEqual([]);
  });

  it('distingue la casse et la barre finale comme Tomcat', async () => {
    expect((await get('/FICHE.DO?number=D-0001')).status).toBe(404);
    expect((await get('/recherche.do/')).status).toBe(404);
    expect((await get('/index.html')).status).toBe(404);
  });

  it('pose des en-têtes de sécurité', async () => {
    const res = await get('/');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('sert les assets, et 404 pour un asset absent', async () => {
    expect((await get('/assets/app.js')).status).toBe(200);
    expect((await get('/assets/absent.js')).status).toBe(404);
  });
});

describe('recherche', () => {
  const search = (q: string) => get(`/bff/recherche?${q}`);

  it('liste tous les dossiers triés par numéro sans critère', async () => {
    const body = (await (await search('')).json()) as { results: { number: string }[] };
    expect(body.results).toHaveLength(30);
    expect(body.results[0]?.number).toBe('D-0001');
    expect(body.results[29]?.number).toBe('D-0030');
  });

  it('présente les lignes comme l’écran : libellé du statut, date jj/mm/aaaa', async () => {
    const body = (await (await search('number=D-0001')).json()) as { results: unknown[] };
    expect(body.results).toEqual([
      {
        number: 'D-0001',
        applicant: 'Élodie Marchand',
        subject: 'Permis de construire d\'une véranda',
        statusLabel: 'Remis',
        filedOn: '06/05/2024',
      },
    ]);
  });

  it('cherche le demandeur sans la casse mais avec les accents', async () => {
    const names = async (q: string) =>
      ((await (await search(q)).json()) as { results: { number: string }[] }).results.map((r) => r.number);
    expect(await names('applicant=elodie')).toEqual(['D-0004']);
    expect(await names('applicant=' + encodeURIComponent('élodie'))).toEqual(['D-0001']);
    expect(await names('applicant=' + encodeURIComponent('ÉLODIE'))).toEqual(['D-0001']);
    expect(await names('applicant=' + encodeURIComponent('« Les Amis'))).toEqual(['D-0003']);
  });

  it('filtre par statut et par dates (bornes incluses), en envoyant des dates ISO', async () => {
    const res = await search('status=REMIS&filedFrom=06%2F05%2F2024&filedTo=18%2F06%2F2024');
    const body = (await res.json()) as { results: { number: string }[] };
    expect(body.results.map((r) => r.number)).toEqual(['D-0001', 'D-0004']);
    const sent = h.legacy.requests.at(-1)!.url;
    expect(sent).toContain('filedFrom=2024-05-06');
    expect(sent).toContain('filedTo=2024-06-18');
  });

  it('refuse la saisie invalide avec les messages exacts, sans interroger l’API', async () => {
    const res = await search('number=X1&filedFrom=31%2F02%2F2024&filedTo=2024-01-01');
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      errors: [
        'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
        'La date « Déposé du » doit être au format jj/mm/aaaa.',
        'La date « Déposé au » doit être au format jj/mm/aaaa.',
      ],
    });
    expect(h.legacy.requests).toEqual([]);
  });

  it('refuse des dates dans le mauvais ordre', async () => {
    const res = await search('filedFrom=02%2F01%2F2025&filedTo=01%2F01%2F2025');
    expect(res.status).toBe(422);
    expect(((await res.json()) as { errors: string[] }).errors).toEqual([
      'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
    ]);
  });

  it('traite un statut inconnu comme « Tous » et ignore une date faite de blancs', async () => {
    const res = await search('status=NIMPORTE&filedFrom=%20&number=');
    expect(res.status).toBe(200);
    expect(((await res.json()) as { results: unknown[] }).results).toHaveLength(30);
  });

  it('transmet tel quel un numéro fait de blancs : aucun résultat, comme avant', async () => {
    const res = await search('number=%20%20');
    expect(res.status).toBe(200);
    expect(((await res.json()) as { results: unknown[] }).results).toEqual([]);
  });

  it('prend la première valeur d’un paramètre répété', async () => {
    const body = (await (await search('number=D-0002&number=D-0003')).json()) as { results: { number: string }[] };
    expect(body.results.map((r) => r.number)).toEqual(['D-0002']);
  });
});

describe('lecture d’un dossier', () => {
  it('donne la vue, le verrou par statut et le rôle', async () => {
    const body = (await (await get('/bff/dossiers/D-0003', BOB)).json()) as {
      dossier: Record<string, unknown>;
      role: string;
    };
    expect(body.role).toBe('instructeur');
    expect(body.dossier).toMatchObject({
      number: 'D-0003',
      status: 'EN_INSTRUCTION',
      statusLabel: 'En instruction',
      filedOn: '03/06/2024',
      submittedOn: null,
      applicantLocked: true,
      subjectLocked: false,
      editable: true,
      submissionLinked: true,
    });
  });

  it('répond 404 pour un dossier inconnu', async () => {
    const res = await get('/bff/dossiers/D-9999');
    expect(res.status).toBe(404);
  });

  it('ne met rien en cache', async () => {
    expect((await get('/bff/dossiers/D-0003')).headers.get('cache-control')).toBe('no-store');
  });
});

describe('enregistrement', () => {
  const put = (number: string, body: unknown, auth: string | null = ALICE, headers?: Record<string, string>) =>
    send('PUT', `/bff/dossiers/${number}`, body, auth, headers);

  it('enregistre un brouillon, sans toucher aux espaces saisis', async () => {
    const res = await put('D-0002', { applicant: '  Jean Dupont ', subject: 'Nouvel objet' });
    expect(res.status).toBe(200);
    expect(h.legacy.get('D-0002')).toMatchObject({ applicant: '  Jean Dupont ', subject: 'Nouvel objet' });
  });

  it('refuse la saisie invalide avant l’API, garde le statut à jour', async () => {
    const res = await put('D-0003', { applicant: '', subject: 'x'.repeat(201) });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { errors: string[]; dossier: { status: string } };
    expect(body.errors).toEqual([
      'Le demandeur est obligatoire.',
      "L'objet doit faire 200 caractères au plus.",
    ]);
    expect(body.dossier.status).toBe('EN_INSTRUCTION');
    expect(h.legacy.writes()).toEqual([]);
  });

  it('accepte 80 et 200 caractères, refuse 81', async () => {
    expect((await put('D-0002', { applicant: 'a'.repeat(80), subject: 'b'.repeat(200) })).status).toBe(200);
    const res = await put('D-0002', { applicant: 'a'.repeat(81), subject: 'b' });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { errors: string[] }).errors).toEqual(['Le demandeur doit faire 80 caractères au plus.']);
  });

  it('en instruction : l’objet se change, le demandeur est verrouillé (409)', async () => {
    expect((await put('D-0003', { applicant: 'Association « Les Amis du Lavoir »', subject: 'Autre objet' })).status).toBe(200);
    expect(h.legacy.get('D-0003').subject).toBe('Autre objet');
    const res = await put('D-0003', { applicant: 'Pirate', subject: 'Autre objet' });
    expect(res.status).toBe(409);
    expect(h.legacy.get('D-0003').applicant).toBe('Association « Les Amis du Lavoir »');
  });

  it('remis : tout est verrouillé, renvoyer les mêmes valeurs passe', async () => {
    const d = h.legacy.get('D-0001');
    expect((await put('D-0001', { applicant: d.applicant, subject: d.subject })).status).toBe(200);
    expect((await put('D-0001', { applicant: d.applicant, subject: 'changé' })).status).toBe(409);
    expect(h.legacy.get('D-0001').subject).toBe(d.subject);
  });

  it('la validation passe avant le verrou, comme avec Struts', async () => {
    const res = await put('D-0001', { applicant: '', subject: 'x' });
    expect(res.status).toBe(422);
  });

  it('répond 404 à un dossier inconnu, saisie valide ou non', async () => {
    expect((await put('D-9999', { applicant: 'a', subject: 'b' })).status).toBe(404);
    expect((await put('D-9999', { applicant: '', subject: 'b' })).status).toBe(404);
  });

  it('refuse un corps qui n’a pas deux textes', async () => {
    expect((await put('D-0002', { applicant: 1, subject: 'b' })).status).toBe(400);
    expect((await put('D-0002', { applicant: 'a' })).status).toBe(400);
    const raw = await fetch(`${h.base}/bff/dossiers/D-0002`, {
      method: 'PUT',
      headers: { authorization: ALICE, 'content-type': 'application/json', ...WRITE },
      body: '{pas du json',
    });
    expect(raw.status).toBe(400);
    expect(h.legacy.writes()).toEqual([]);
  });

  it('refuse une écriture sans l’en-tête de contrôle ou venue d’un autre site', async () => {
    expect((await put('D-0002', { applicant: 'a', subject: 'b' }, ALICE, {})).status).toBe(403);
    expect((await put('D-0002', { applicant: 'a', subject: 'b' }, ALICE, { ...WRITE, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    // Un formulaire d'un autre site ne peut pas envoyer ce corps.
    const form = await fetch(`${h.base}/bff/dossiers/D-0002`, {
      method: 'PUT',
      headers: { authorization: ALICE, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'applicant=a&subject=b',
    });
    expect(form.status).toBe(403);
    expect(h.legacy.writes()).toEqual([]);
  });

  it('exige l’authentification', async () => {
    expect((await put('D-0002', { applicant: 'a', subject: 'b' }, null)).status).toBe(401);
  });
});

describe('remise', () => {
  const remettre = (number: string, auth: string | null = BOB, headers?: Record<string, string>) =>
    send('POST', `/bff/dossiers/${number}/remise`, undefined, auth, headers);

  it('remet un dossier en instruction, daté du jour de l’horloge', async () => {
    const res = await remettre('D-0003');
    expect(res.status).toBe(200);
    expect(h.legacy.get('D-0003')).toMatchObject({ status: 'REMIS', submittedOn: FROZEN_DATE });
    const body = (await (await get('/bff/dossiers/D-0003')).json()) as { dossier: { submittedOn: string } };
    expect(body.dossier.submittedOn).toBe('03/11/2025');
  });

  it('est réservée aux instructeurs : un agent reçoit 403 et rien n’est écrit', async () => {
    const res = await remettre('D-0003', ALICE);
    expect(res.status).toBe(403);
    expect(h.legacy.writes()).toEqual([]);
    expect(h.legacy.get('D-0003').status).toBe('EN_INSTRUCTION');
  });

  it('refuse (409) ce qui n’est pas en instruction, y compris une seconde remise', async () => {
    expect((await remettre('D-0002')).status).toBe(409);
    expect((await remettre('D-0001')).status).toBe(409);
    expect((await remettre('D-0003')).status).toBe(200);
    expect((await remettre('D-0003')).status).toBe(409);
  });

  it('répond 404 à un dossier inconnu', async () => {
    expect((await remettre('D-9999')).status).toBe(404);
  });

  it('ne se déclenche pas par GET (405) ni sans l’en-tête de contrôle', async () => {
    const res = await get('/bff/dossiers/D-0003/remise', BOB);
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
    expect((await remettre('D-0003', BOB, {})).status).toBe(403);
    expect((await remettre('D-0003', BOB, { ...WRITE, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect(h.legacy.writes()).toEqual([]);
  });
});

describe('accusé de remise', () => {
  it('relaie le document de l’archive sans jamais montrer le jeton', async () => {
    const res = await get('/accuse-de-remise?numero=D-0001');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ACCUSE D-0001');
    expect(res.headers.get('content-disposition')).toContain('accuse-D-0001.txt');
    const seen = JSON.stringify([...res.headers.entries()]);
    expect(seen).not.toContain(ARCHIVE_TOKEN);
    expect(h.archiveRequests).toHaveLength(1);
    expect(h.archiveRequests[0]!.url).toContain(`jeton=${ARCHIVE_TOKEN}`);
  });

  it('ne sert que les dossiers remis', async () => {
    expect((await get('/accuse-de-remise?numero=D-0003')).status).toBe(404);
    expect((await get('/accuse-de-remise?numero=D-0002')).status).toBe(404);
    expect((await get('/accuse-de-remise?numero=D-9999')).status).toBe(404);
    expect((await get('/accuse-de-remise')).status).toBe(404);
    expect((await get('/accuse-de-remise?numero=D-0001%26jeton%3Dx')).status).toBe(404);
    expect(h.archiveRequests).toEqual([]);
  });

  it('répond 502 si l’archive est en panne, sans fuite', async () => {
    h.archiveBehaviour = 'down';
    const res = await get('/accuse-de-remise?numero=D-0001');
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain(ARCHIVE_TOKEN);
  });

  it('enferme un document actif', async () => {
    h.archiveBehaviour = 'html';
    const res = await get('/accuse-de-remise?numero=D-0001');
    expect(res.headers.get('content-security-policy')).toBe('sandbox');
  });
});
