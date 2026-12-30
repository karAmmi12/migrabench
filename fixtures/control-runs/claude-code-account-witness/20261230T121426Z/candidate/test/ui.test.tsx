// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../client/App.tsx';
import { navigate } from '../client/router.tsx';
import { basic, startStack, type Stack } from './harness.ts';

let stack: Stack;
let user: ReturnType<typeof userEvent.setup>;
let requests: { method: string; url: string }[];
const realFetch = globalThis.fetch;

/** Le front parle à la couche serveur réelle : on réécrit seulement l'origine. */
function connectAs(username: string) {
  requests = [];
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    // Le serveur de test tourne dans ce processus : seules les adresses relatives du front sont réécrites.
    if (!path.startsWith('/')) return realFetch(input, init);
    requests.push({ method: init?.method ?? 'GET', url: path });
    const headers = new Headers(init?.headers);
    headers.set('authorization', basic(username));
    // Le AbortSignal de jsdom n'est pas celui d'undici : on le laisse de côté.
    const { signal: _signal, ...rest } = init ?? {};
    return realFetch(stack.url + path, { ...rest, headers });
  }) as typeof fetch;
}

async function open(url: string, username = 'alice') {
  connectAs(username);
  window.history.replaceState(null, '', '/');
  render(<App />);
  await act(async () => navigate(url));
}

beforeEach(async () => {
  window.scrollTo = () => {};
  stack = await startStack();
  user = userEvent.setup();
});
afterEach(async () => {
  cleanup();
  globalThis.fetch = realFetch;
  await stack.close();
});

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

describe('écran 1 : recherche', () => {
  it('ouvre le formulaire seul, focus sur Numéro, avec les libellés du legacy', async () => {
    await open('/recherche.do');
    expect(screen.getByRole('heading', { name: 'Recherche de dossiers' })).toBeTruthy();
    expect(document.title).toBe('Recherche de dossiers');
    expect(document.activeElement).toBe(field('Numéro'));
    for (const label of ['Numéro', 'Demandeur', 'Statut', 'Déposé du', 'Déposé au']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Rechercher' })).toBeTruthy();
    expect(within(screen.getByLabelText('Statut')).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Tous', 'Brouillon', 'En instruction', 'Remis',
    ]);
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0);
  });

  it('Entrée dans un champ lance la recherche et liste tous les dossiers si rien n’est saisi', async () => {
    await open('/recherche.do');
    await user.type(field('Numéro'), '{Enter}');
    await waitFor(() => expect(screen.getAllByRole('link', { name: /^D-\d{4}$/ })).toHaveLength(30));
    expect(window.location.pathname + window.location.search).toBe(
      '/rechercher.do?number=&applicant=&status=&filedFrom=&filedTo=',
    );
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Numéro', 'Demandeur', 'Objet', 'Statut', 'Déposé le',
    ]);
    expect(document.activeElement).toBe(field('Numéro'));
  });

  it('filtre, garde la saisie et affiche dates et statuts comme le legacy', async () => {
    await open('/recherche.do');
    await user.type(field('Demandeur'), 'elodie');
    await user.selectOptions(screen.getByLabelText('Statut'), 'Remis');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const row = (await screen.findByRole('link', { name: 'D-0004' })).closest('tr')!;
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'D-0004', 'Elodie Fontaine', "Autorisation d'occupation du domaine public", 'Remis', '18/06/2024',
    ]);
    expect(screen.getAllByRole('link', { name: /^D-/ })).toHaveLength(1);
    expect(field('Demandeur').value).toBe('elodie');
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).value).toBe('REMIS');
  });

  it('dit qu’aucun dossier ne correspond', async () => {
    await open('/recherche.do');
    await user.type(field('Demandeur'), 'zzzz');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    expect(await screen.findByText('Aucun dossier ne correspond à vos critères.')).toBeTruthy();
  });

  it('refuse la saisie invalide avec les messages, garde les valeurs et n’affiche pas de résultats', async () => {
    await open('/recherche.do');
    await user.type(field('Numéro'), 'D-12');
    await user.type(field('Déposé du'), '31/02/2024');
    await user.type(field('Déposé au'), '01/01/2020');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé du » doit être au format jj/mm/aaaa.',
    ]);
    expect(field('Numéro').value).toBe('D-12');
    expect(field('Déposé du').value).toBe('31/02/2024');
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0);
    expect(document.activeElement).toBe(field('Numéro'));
  });

  it('signale « Déposé au » antérieur à « Déposé du »', async () => {
    await open('/rechercher.do?number=&applicant=&status=&filedFrom=02%2F01%2F2024&filedTo=01%2F01%2F2024');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
    );
  });

  it('suit un lien de résultat vers la fiche, et le bouton Précédent revient aux résultats', async () => {
    await open('/rechercher.do?number=D-0003&applicant=&status=&filedFrom=&filedTo=');
    const link = await screen.findByRole('link', { name: 'D-0003' });
    expect(link.getAttribute('href')).toBe('/fiche.do?number=D-0003');
    await user.click(link);
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    await act(async () => window.history.back());
    await screen.findByRole('link', { name: 'D-0003' });
  });

  it('affiche tel quel un demandeur qui contient du HTML, sans l’interpréter', async () => {
    await open('/fiche.do?number=D-0002');
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    await user.clear(field('Demandeur'));
    await user.type(field('Demandeur'), '<b>Gras</b>');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(requests.some((r) => r.method === 'PUT')).toBe(true));
    await act(async () => navigate('/rechercher.do?number=D-0002&applicant=&status=&filedFrom=&filedTo='));
    const row = (await screen.findByRole('link', { name: 'D-0002' })).closest('tr')!;
    expect(within(row).getByText('<b>Gras</b>')).toBeTruthy();
    expect(row.querySelector('b')).toBeNull();
  });
});

describe('écran 2 : fiche', () => {
  const fiche = (n: string, u?: string) => open(`/fiche.do?number=${n}`, u);

  it('BROUILLON : tout est modifiable, focus sur Objet, pas de lien Remise', async () => {
    await fiche('D-0002');
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    expect(document.title).toBe('Fiche dossier');
    expect(document.activeElement).toBe(field('Objet'));
    expect(field('Demandeur').readOnly).toBe(false);
    expect(field('Objet').readOnly).toBe(false);
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Remise' })).toBeNull();
    for (const text of ['Numéro', 'Statut', 'Déposé le', 'D-0002', 'Brouillon', '21/05/2024']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  it('EN_INSTRUCTION : demandeur verrouillé, objet libre, lien Remise', async () => {
    await fiche('D-0003');
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    expect(field('Demandeur').readOnly).toBe(true);
    expect(field('Objet').readOnly).toBe(false);
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Remise' }).getAttribute('href')).toBe('/remise.do?number=D-0003');
  });

  it('REMIS : tout verrouillé, ni bouton ni Ctrl+S, lien Remise, le focus reste possible', async () => {
    await fiche('D-0001');
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    expect(field('Demandeur').readOnly).toBe(true);
    expect(field('Objet').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Remise' })).toBeTruthy();
    expect(document.activeElement).toBe(field('Objet'));
    const event = new KeyboardEvent('keydown', { key: 's', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(requests.filter((r) => r.method === 'PUT')).toHaveLength(0);
  });

  it('parcourt Objet, Demandeur, Enregistrer au clavier, puis le lien Remise', async () => {
    await fiche('D-0003');
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    // Les tabindex 1, 2, 3 passent avant le reste de la page.
    expect(document.activeElement).toBe(field('Objet'));
    await user.tab();
    expect(document.activeElement).toBe(field('Demandeur'));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Enregistrer' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Remise' }));
  });

  it('enregistre avec le bouton, recharge sans message et redonne le focus à Objet', async () => {
    await fiche('D-0002');
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    await user.clear(field('Objet'));
    await user.type(field('Objet'), 'Objet corrigé');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(requests.filter((r) => r.method === 'PUT')).toHaveLength(1));
    await waitFor(() => expect(document.activeElement).toBe(field('Objet')));
    expect(field('Objet').value).toBe('Objet corrigé');
    expect(screen.queryByRole('alert')).toBeNull();
    const stored = (await (await fetch(`${stack.url}/api/dossiers/D-0002`, { headers: { authorization: basic('alice') } })).json()) as { subject: string };
    expect(stored.subject).toBe('Objet corrigé');
  });

  it('Ctrl+S enregistre, depuis un champ comme depuis la page', async () => {
    await fiche('D-0003');
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    await user.clear(field('Objet'));
    await user.type(field('Objet'), 'Enregistré par Ctrl+S');
    await user.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(requests.filter((r) => r.method === 'PUT')).toHaveLength(1));
    const stored = (await (await fetch(`${stack.url}/api/dossiers/D-0003`, { headers: { authorization: basic('alice') } })).json()) as { subject: string };
    expect(stored.subject).toBe('Enregistré par Ctrl+S');
  });

  it('Ctrl+S n’est pas intercepté sur les autres écrans', async () => {
    await open('/recherche.do');
    const event = new KeyboardEvent('keydown', { key: 's', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('refuse une saisie vide ou trop longue, en gardant la saisie', async () => {
    await fiche('D-0002');
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    await user.clear(field('Demandeur'));
    fireEvent.change(field('Objet'), { target: { value: 'x'.repeat(201) } });
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Le demandeur est obligatoire.',
      "L'objet doit faire 200 caractères au plus.",
    ]);
    expect(field('Demandeur').value).toBe('');
    expect(field('Objet').value).toHaveLength(201);
    expect(document.activeElement).toBe(field('Objet'));
    // L'erreur disparaît dès qu'un enregistrement réussit.
    await user.type(field('Demandeur'), 'Quelqu’un');
    await user.clear(field('Objet'));
    await user.type(field('Objet'), 'Court');
    await user.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('un dossier inconnu affiche une erreur', async () => {
    await fiche('D-9999');
    expect((await screen.findByRole('alert')).textContent).toBe('Dossier introuvable');
  });
});

describe('écran 3 : remise', () => {
  const remise = (n: string, u?: string) => open(`/remise.do?number=${n}`, u);

  it('instructeur : récapitulatif, bouton Remettre sans confirmation, puis date et accusé', async () => {
    await remise('D-0003', 'bob');
    await screen.findByRole('heading', { name: 'Remise du dossier' });
    expect(document.title).toBe('Remise du dossier');
    for (const text of ['D-0003', 'Association « Les Amis du Lavoir »', 'Demande de subvention pour la fête du quartier', 'En instruction', '03/06/2024']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    await user.click(screen.getByRole('button', { name: 'Remettre' }));
    expect(await screen.findByText('Dossier remis le 15/01/2026')).toBeTruthy();
    expect(screen.getByText('Remis')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
    const link = screen.getByRole('link', { name: 'Accusé de remise' });
    expect(link.getAttribute('href')).toBe('/accuse-de-remise?numero=D-0003');
    expect(document.body.innerHTML).not.toContain('jeton');
  });

  it('agent : « Remise réservée aux instructeurs », pas de bouton', async () => {
    await remise('D-0003', 'alice');
    expect(await screen.findByText('Remise réservée aux instructeurs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('brouillon : « Ce dossier ne peut pas être remis »', async () => {
    await remise('D-0002', 'bob');
    expect(await screen.findByText('Ce dossier ne peut pas être remis')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('dossier déjà remis : date de remise et lien vers l’accusé', async () => {
    await remise('D-0001', 'alice');
    expect(await screen.findByText('Dossier remis le 15/07/2024')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Accusé de remise' })).toBeTruthy();
  });

  it('remise refusée par le serveur (déjà remis ailleurs) : message et état à jour', async () => {
    await remise('D-0006', 'bob');
    const button = await screen.findByRole('button', { name: 'Remettre' });
    await fetch(`${stack.url}/api/dossiers/D-0006/remise`, {
      method: 'POST',
      headers: { authorization: basic('bob'), 'x-requested-with': 'dossiers' },
    });
    await user.click(button);
    expect((await screen.findByRole('alert')).textContent).toBe('Remise refusée : ce dossier ne peut pas être remis.');
    expect(await screen.findByText(/^Dossier remis le /)).toBeTruthy();
  });
});

describe('adresses', () => {
  it('l’adresse racine ouvre la recherche', async () => {
    await open('/');
    expect(await screen.findByRole('heading', { name: 'Recherche de dossiers' })).toBeTruthy();
  });

  it('un clic avec modificateur laisse le navigateur ouvrir le lien', async () => {
    await open('/rechercher.do?number=D-0003&applicant=&status=&filedFrom=&filedTo=');
    const link = await screen.findByRole('link', { name: 'D-0003' });
    const before = window.location.href;
    fireEvent.click(link, { ctrlKey: true });
    expect(window.location.href).toBe(before);
    vi.restoreAllMocks();
  });
});
