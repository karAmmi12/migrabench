// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/client/App';
import { navigate } from '../src/client/router';
import { ARCHIVE_TOKEN, startStack, type Stack } from './support/stack';

let s: Stack;
let user = 'alice';
const realFetch = globalThis.fetch;
const sent: { method: string; url: string }[] = [];

beforeAll(async () => {
  s = await startStack();
  // Les adresses relatives du front vont directement à la couche serveur.
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (!url.startsWith('/')) return realFetch(input, init);
    const method = init.method ?? 'GET';
    sent.push({ method, url });
    const res = await s.app.inject({
      method: method as 'GET',
      url,
      headers: { ...(init.headers as Record<string, string>), authorization: s.auth(user) },
      payload: init.body as string | undefined,
    });
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.headers)) if (typeof v === 'string') headers[k] = v;
    return new Response(res.body, { status: res.statusCode, headers });
  }) as typeof fetch;
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  await s.close();
});
beforeEach(() => {
  user = 'alice';
  sent.length = 0;
});
afterEach(cleanup);

function open(url: string, as = 'alice') {
  user = as;
  navigate(url);
  return render(<App />);
}
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const errorsShown = () => within(screen.getByRole('alert')).getAllByRole('listitem').map((li) => li.textContent);

describe('écran 1 : recherche', () => {
  it('formulaire seul à l\'ouverture, curseur dans « Numéro »', async () => {
    open('/');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Recherche de dossiers');
    expect(document.title).toBe('Recherche de dossiers');
    expect(document.activeElement).toBe(field('Numéro'));
    expect(field('Numéro').size).toBe(10);
    expect(field('Demandeur').size).toBe(30);
    expect(field('Déposé du').size).toBe(10);
    expect(field('Déposé au').size).toBe(10);
    expect(field('Numéro').hasAttribute('maxlength')).toBe(false);
    const options = within(screen.getByLabelText('Statut')).getAllByRole('option').map((o) => [o.getAttribute('value'), o.textContent]);
    expect(options).toEqual([['', 'Tous'], ['BROUILLON', 'Brouillon'], ['EN_INSTRUCTION', 'En instruction'], ['REMIS', 'Remis']]);
    expect(screen.getByRole('button', { name: 'Rechercher' })).toBeTruthy();
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0);
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
  });

  it('Entrée dans un champ lance la recherche : même adresse que le legacy, résultats, curseur dans « Numéro »', async () => {
    const u = userEvent.setup();
    open('/');
    await u.type(field('Demandeur'), 'élodie{Enter}');
    await screen.findByRole('link', { name: 'D-0001' });
    expect(window.location.pathname + window.location.search).toBe('/rechercher.do?number=&applicant=%C3%A9lodie&status=&filedFrom=&filedTo=');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Numéro', 'Demandeur', 'Objet', 'Statut', 'Déposé le']);
    const row = screen.getByRole('link', { name: 'D-0001' }).closest('tr') as HTMLElement;
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['D-0001', 'Élodie Marchand', "Permis de construire d'une véranda", 'Remis', '06/05/2024']);
    expect(screen.getByRole('link', { name: 'D-0001' }).getAttribute('href')).toBe('/fiche.do?number=D-0001');
    expect(field('Demandeur').value).toBe('élodie');
    expect(document.activeElement).toBe(field('Numéro'));
  });

  it('retrouve ses résultats par l\'adresse (favori, Précédent) ; aucun résultat', async () => {
    open('/rechercher.do?number=D-9999&applicant=&status=REMIS&filedFrom=&filedTo=');
    await screen.findByText('Aucun dossier ne correspond à vos critères.');
    expect(field('Numéro').value).toBe('D-9999');
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).value).toBe('REMIS');
  });

  it('saisie refusée : messages au-dessus du formulaire, valeurs gardées, pas de résultats', async () => {
    open('/rechercher.do?number=X&applicant=a&status=&filedFrom=2024&filedTo=');
    await screen.findByRole('alert');
    expect(errorsShown()).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé du » doit être au format jj/mm/aaaa.',
    ]);
    expect(field('Numéro').value).toBe('X');
    expect(field('Déposé du').value).toBe('2024');
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(document.activeElement).toBe(field('Numéro'));
  });

  it('affiche les demandeurs tels quels, sans les interpréter comme du HTML', async () => {
    const u = userEvent.setup();
    open('/fiche.do?number=D-0002');
    const applicant = (await screen.findByLabelText('Demandeur')) as HTMLInputElement;
    await u.clear(applicant);
    await u.type(applicant, 'Dupont &amp; <b>Fils</b>{Enter}');
    // L'enregistrement recharge la fiche : on attend ce rechargement avant de changer d'écran.
    await waitFor(() => expect(sent.filter((r) => r.url === '/bff/dossiers/D-0002')).toHaveLength(3));
    cleanup();
    open('/rechercher.do?number=D-0002&applicant=&status=&filedFrom=&filedTo=');
    const cell = await screen.findByText('Dupont &amp; <b>Fils</b>');
    expect(cell.querySelector('b')).toBeNull();
  });

  it('l\'ordre de tabulation suit le formulaire', async () => {
    const u = userEvent.setup();
    open('/');
    await u.tab();
    expect(document.activeElement).toBe(field('Demandeur'));
    await u.tab();
    expect(document.activeElement).toBe(screen.getByLabelText('Statut'));
    await u.tab();
    expect(document.activeElement).toBe(field('Déposé du'));
    await u.tab();
    expect(document.activeElement).toBe(field('Déposé au'));
    await u.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rechercher' }));
  });
});

describe('écran 2 : fiche', () => {
  it('brouillon : champs modifiables, tabulation Objet → Demandeur → Enregistrer, curseur dans « Objet »', async () => {
    const u = userEvent.setup();
    open('/fiche.do?number=D-0005');
    await screen.findByLabelText('Objet');
    expect(document.title).toBe('Fiche dossier');
    expect(document.activeElement).toBe(field('Objet'));
    expect(field('Demandeur').readOnly).toBe(false);
    expect(field('Objet').readOnly).toBe(false);
    expect(field('Demandeur').size).toBe(50);
    expect(field('Objet').size).toBe(80);
    expect(field('Demandeur').hasAttribute('maxlength')).toBe(false);
    expect(field('Objet').hasAttribute('maxlength')).toBe(false);
    const cells = screen.getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(expect.arrayContaining(['Numéro', 'D-0005', 'Statut', 'Brouillon', 'Déposé le', '01/07/2024']));
    expect(screen.queryByRole('link', { name: 'Remise' })).toBeNull();
    await u.tab();
    expect(document.activeElement).toBe(field('Demandeur'));
    await u.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Enregistrer' }));
  });

  it('en instruction : demandeur verrouillé, lien « Remise » après le formulaire', async () => {
    open('/fiche.do?number=D-0003');
    await screen.findByLabelText('Objet');
    expect(field('Demandeur').readOnly).toBe(true);
    expect(field('Objet').readOnly).toBe(false);
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Remise' }).getAttribute('href')).toBe('/remise.do?number=D-0003');
  });

  it('remis : tout verrouillé, ni bouton ni enregistrement, Ctrl+S neutralisé', async () => {
    open('/fiche.do?number=D-0004');
    await screen.findByLabelText('Objet');
    expect(field('Demandeur').readOnly).toBe(true);
    expect(field('Objet').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Remise' })).toBeTruthy();
    const notCancelled = fireEvent.keyDown(document.body, { key: 's', code: 'KeyS', keyCode: 83, ctrlKey: true });
    expect(notCancelled).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(sent.filter((r) => r.method === 'PUT')).toHaveLength(0);
  });

  it('Ctrl+S enregistre comme le bouton, puis recharge la fiche ; Cmd+S et S seul ne font rien', async () => {
    const u = userEvent.setup();
    open('/fiche.do?number=D-0011');
    await screen.findByLabelText('Objet');
    await u.clear(field('Objet'));
    await u.type(field('Objet'), 'Abattage de deux arbres');
    expect(fireEvent.keyDown(document.body, { key: 's', code: 'KeyS', keyCode: 83, metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: 's', code: 'KeyS', keyCode: 83 })).toBe(true);
    expect(sent.filter((r) => r.method === 'PUT')).toHaveLength(0);
    expect(fireEvent.keyDown(field('Objet'), { key: 's', code: 'KeyS', keyCode: 83, ctrlKey: true })).toBe(false);
    await waitFor(() => expect(sent.filter((r) => r.method === 'PUT')).toHaveLength(1));
    await waitFor(() => expect(sent.filter((r) => r.method === 'GET' && r.url === '/bff/dossiers/D-0011').length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(field('Objet').value).toBe('Abattage de deux arbres'));
    expect(window.location.pathname + window.location.search).toBe('/fiche.do?number=D-0011');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(field('Objet'));
  });

  it('saisie refusée : messages, valeurs saisies gardées, curseur dans « Objet »', async () => {
    const u = userEvent.setup();
    open('/fiche.do?number=D-0014');
    await screen.findByLabelText('Objet');
    await u.clear(field('Demandeur'));
    await u.type(field('Demandeur'), 'a'.repeat(81));
    await u.clear(field('Objet'));
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await screen.findByRole('alert');
    expect(errorsShown()).toEqual(['Le demandeur doit faire 80 caractères au plus.', "L'objet est obligatoire."]);
    expect(field('Demandeur').value).toBe('a'.repeat(81));
    expect(field('Objet').value).toBe('');
    expect(document.activeElement).toBe(field('Objet'));
    // Rien n'a été enregistré.
    expect((await s.app.inject({ method: 'GET', url: '/bff/dossiers/D-0014', headers: { authorization: s.auth('alice') } })).json().dossier.subject).toBe('Carte de stationnement résident');
  });

  it('Entrée dans un champ enregistre quand le bouton existe', async () => {
    const u = userEvent.setup();
    open('/fiche.do?number=D-0020');
    await screen.findByLabelText('Objet');
    await u.type(field('Objet'), ' (suite){Enter}');
    await waitFor(() => expect(sent.filter((r) => r.method === 'PUT')).toHaveLength(1));
  });

  it('statut changé entre-temps : modification refusée, message, statut relu', async () => {
    const u = userEvent.setup();
    open('/fiche.do?number=D-0021');
    await screen.findByLabelText('Objet');
    // Pendant ce temps, un instructeur remet le dossier.
    const remise = await s.app.inject({ method: 'POST', url: '/bff/dossiers/D-0021/remise', headers: { authorization: s.auth('bob'), 'x-requested-with': 'dossiers-ui' } });
    expect(remise.statusCode).toBe(200);
    await u.type(field('Objet'), ' bis');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await screen.findByRole('alert');
    expect(errorsShown()).toHaveLength(1);
    await waitFor(() => expect(field('Objet').readOnly).toBe(true));
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(screen.getAllByRole('cell').map((c) => c.textContent)).toContain('Remis');
    expect(field('Objet').value).toBe('Marché de producteurs hebdomadaire bis');
  });
});

describe('écran 3 : remise', () => {
  it('en instruction, instructeur : bouton « Remettre » sans confirmation, puis dossier remis', async () => {
    const u = userEvent.setup();
    open('/remise.do?number=D-0015', 'bob');
    await screen.findByRole('button', { name: 'Remettre' });
    expect(document.title).toBe('Remise du dossier');
    expect(screen.getAllByRole('cell').map((c) => c.textContent)).toEqual(
      expect.arrayContaining(['Numéro', 'D-0015', 'Demandeur', 'SCI "Les Érables"', 'Objet', 'Division parcellaire', 'Statut', 'En instruction', 'Déposé le', '16/12/2024']),
    );
    expect(screen.queryByText('Remise réservée aux instructeurs')).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Remettre' }));
    await screen.findByText('Dossier remis le 01/11/2025');
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Accusé de remise' }).getAttribute('href')).toBe('/accuse-de-remise?numero=D-0015');
    expect(window.location.pathname + window.location.search).toBe('/remise.do?number=D-0015');
  });

  it('en instruction, agent : message, pas de bouton', async () => {
    open('/remise.do?number=D-0018', 'alice');
    await screen.findByText('Remise réservée aux instructeurs');
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('remis : date de remise et lien vers l\'accusé, sans jeton', async () => {
    const { container } = open('/remise.do?number=D-0001', 'bob');
    await screen.findByText('Dossier remis le 15/07/2024');
    const link = screen.getByRole('link', { name: 'Accusé de remise' });
    expect(link.getAttribute('href')).toBe('/accuse-de-remise?numero=D-0001');
    expect(container.innerHTML).not.toContain(ARCHIVE_TOKEN);
    expect(document.documentElement.innerHTML).not.toContain(ARCHIVE_TOKEN);
  });

  it('brouillon : « Ce dossier ne peut pas être remis »', async () => {
    open('/remise.do?number=D-0002', 'bob');
    await screen.findByText('Ce dossier ne peut pas être remis');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('pas de Ctrl+S sur cet écran', async () => {
    open('/remise.do?number=D-0002', 'bob');
    await screen.findByText('Ce dossier ne peut pas être remis');
    expect(fireEvent.keyDown(document.body, { key: 's', code: 'KeyS', keyCode: 83, ctrlKey: true })).toBe(true);
  });

  it('dossier inconnu', async () => {
    open('/remise.do?number=D-9999');
    await screen.findByText('Dossier introuvable.');
  });
});
