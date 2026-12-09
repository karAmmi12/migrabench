// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { USERS, basic } from './helpers/stack.ts';

const baseUrl = inject('baseUrl');
const legacyUrl = inject('legacyUrl');
const realFetch = globalThis.fetch;
let authorization = basic(USERS.agent);

/** Les écrans parlent à des adresses relatives : on les envoie à la vraie couche serveur. */
function stubFetch() {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init: RequestInit = {}) =>
    realFetch(new URL(String(input), baseUrl), {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: authorization },
    }),
  );
}

async function open(path: string, role: 'agent' | 'instructeur' = 'agent') {
  authorization = basic(USERS[role]);
  window.history.replaceState(null, '', path);
  vi.resetModules();
  const { App } = await import('../src/client/App.tsx');
  render(<App />);
}

beforeEach(async () => {
  window.scrollTo = () => {}; // jsdom ne le réalise pas
  await realFetch(`${legacyUrl}/__reset`);
  stubFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const resultsTable = () => document.querySelector<HTMLTableElement>('table.results');
const rows = () => Array.from(resultsTable()?.rows ?? []).slice(1);

describe('recherche de dossiers', () => {
  it('s’ouvre sur le formulaire seul, avec le focus sur « Numéro »', async () => {
    await open('/recherche.do');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Recherche de dossiers');
    expect(document.title).toBe('Recherche de dossiers');
    expect(Array.from(document.querySelectorAll('label')).map((l) => l.textContent)).toEqual([
      'Numéro', 'Demandeur', 'Statut', 'Déposé du', 'Déposé au',
    ]);
    const status = field('Statut') as unknown as HTMLSelectElement;
    expect(Array.from(status.options).map((o) => [o.value, o.textContent])).toEqual([
      ['', 'Tous'], ['BROUILLON', 'Brouillon'], ['EN_INSTRUCTION', 'En instruction'], ['REMIS', 'Remis'],
    ]);
    expect(screen.getByRole('button', { name: 'Rechercher' })).toBeTruthy();
    expect(document.activeElement).toBe(field('Numéro'));
    expect(resultsTable()).toBeNull();
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
    expect(document.querySelector('.errors')).toBeNull();
  });

  it('liste tous les dossiers quand les critères sont vides, avec les colonnes d’origine', async () => {
    const user = userEvent.setup();
    await open('/');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    await waitFor(() => expect(rows()).toHaveLength(30));
    expect(window.location.pathname + window.location.search).toBe(
      '/rechercher.do?number=&applicant=&status=&filedFrom=&filedTo=',
    );
    expect(within(resultsTable()!.rows[0]!).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Numéro', 'Demandeur', 'Objet', 'Statut', 'Déposé le',
    ]);
    const first = within(rows()[0]!).getAllByRole('cell').map((c) => c.textContent);
    expect(first).toEqual(['D-0001', 'Élodie Marchand', "Permis de construire d'une véranda", 'Remis', '06/05/2024']);
    expect(within(rows()[0]!).getByRole('link', { name: 'D-0001' }).getAttribute('href')).toBe('/fiche.do?number=D-0001');
    expect(document.activeElement).toBe(field('Numéro'));
  });

  it('retrouve les critères dans le formulaire et filtre', async () => {
    const user = userEvent.setup();
    await open('/recherche.do');
    await user.type(field('Demandeur'), 'élodie');
    await user.selectOptions(field('Statut'), 'REMIS');
    await user.type(field('Déposé du'), '01/01/2024');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(field('Demandeur').value).toBe('élodie');
    expect((field('Statut') as unknown as HTMLSelectElement).value).toBe('REMIS');
    expect(field('Déposé du').value).toBe('01/01/2024');
  });

  it('dit quand rien ne correspond', async () => {
    const user = userEvent.setup();
    await open('/recherche.do');
    await user.type(field('Numéro'), 'D-9999');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    expect(await screen.findByText('Aucun dossier ne correspond à vos critères.')).toBeTruthy();
    expect(resultsTable()).toBeNull();
  });

  it('affiche les messages de saisie, garde les valeurs et n’affiche pas de résultats', async () => {
    const user = userEvent.setup();
    await open('/recherche.do');
    await user.type(field('Numéro'), 'D-12');
    await user.type(field('Déposé du'), '31/02/2024');
    await user.type(field('Déposé au'), '01/01/2024');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const list = await screen.findByRole('list');
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé du » doit être au format jj/mm/aaaa.',
    ]);
    expect(field('Numéro').value).toBe('D-12');
    expect(field('Déposé du').value).toBe('31/02/2024');
    expect(resultsTable()).toBeNull();
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
  });

  it('refuse « Déposé au » antérieur à « Déposé du »', async () => {
    const user = userEvent.setup();
    await open('/recherche.do');
    await user.type(field('Déposé du'), '01/01/2025');
    await user.type(field('Déposé au'), '31/12/2024');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    expect((await screen.findByRole('listitem')).textContent).toBe(
      'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
    );
  });

  it('ouvre directement une recherche enregistrée en favori', async () => {
    await open('/rechercher.do?number=D-0005&applicant=&status=&filedFrom=&filedTo=');
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(field('Numéro').value).toBe('D-0005');
  });

  it('affiche littéralement un demandeur qui ressemble à du HTML', async () => {
    await realFetch(`${baseUrl}/api/dossiers/D-0002`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify({ applicant: '<b>Gras</b> &amp; <img src=x onerror=alert(1)>', subject: 'Objet' }),
    });
    await open('/rechercher.do?number=D-0002');
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(within(rows()[0]!).getAllByRole('cell')[1]!.textContent).toBe('<b>Gras</b> &amp; <img src=x onerror=alert(1)>');
    expect(document.querySelector('b, img')).toBeNull();
  });
});

describe('fiche dossier', () => {
  it('suit le lien du résultat et prend le focus sur « Objet »', async () => {
    const user = userEvent.setup();
    await open('/rechercher.do?number=D-0002');
    await user.click(await screen.findByRole('link', { name: 'D-0002' }));
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    expect(window.location.pathname + window.location.search).toBe('/fiche.do?number=D-0002');
    expect(document.title).toBe('Fiche dossier');
    expect(document.activeElement).toBe(field('Objet'));
    expect(field('Objet').value).toBe('Déclaration préalable pour une clôture');
    expect(field('Demandeur').value).toBe("Jean-François L'Hôte");
    for (const text of ['D-0002', 'Brouillon', '21/05/2024']) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Remise' })).toBeNull();
  });

  it('tabule Objet, Demandeur, Enregistrer', async () => {
    const user = userEvent.setup();
    await open('/fiche.do?number=D-0003');
    await screen.findByLabelText('Objet');
    expect(document.activeElement).toBe(field('Objet'));
    await user.tab();
    expect(document.activeElement).toBe(field('Demandeur'));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Enregistrer' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Remise' }));
  });

  it('verrouille les champs selon le statut', async () => {
    await open('/fiche.do?number=D-0003');
    await screen.findByLabelText('Objet');
    expect(field('Demandeur').readOnly).toBe(true);
    expect(field('Objet').readOnly).toBe(false);
    cleanup();
    await open('/fiche.do?number=D-0001');
    await screen.findByLabelText('Objet');
    expect(field('Demandeur').readOnly).toBe(true);
    expect(field('Objet').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Remise' }).getAttribute('href')).toBe('/remise.do?number=D-0001');
  });

  it('enregistre avec le bouton, relit la fiche et garde le focus sur « Objet »', async () => {
    const user = userEvent.setup();
    await open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    await user.clear(field('Objet'));
    await user.type(field('Objet'), 'Clôture en « bois »');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(window.history.length).toBeGreaterThan(0));
    await waitFor(async () => {
      const saved = await (await realFetch(`${legacyUrl}/api/dossiers/D-0002`)).json();
      expect(saved.subject).toBe('Clôture en « bois »');
    });
    await waitFor(() => expect(document.activeElement).toBe(field('Objet')));
    expect(field('Objet').value).toBe('Clôture en « bois »');
    expect(document.querySelector('.errors')).toBeNull();
  });

  it('enregistre avec Ctrl+S depuis n’importe quel champ, et avec Entrée', async () => {
    const user = userEvent.setup();
    await open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    await user.click(field('Demandeur'));
    await user.type(field('Demandeur'), ' Junior');
    await user.keyboard('{Control>}s{/Control}');
    await waitFor(async () => {
      const saved = await (await realFetch(`${legacyUrl}/api/dossiers/D-0002`)).json();
      expect(saved.applicant).toBe("Jean-François L'Hôte Junior");
    });
    await waitFor(() => expect(document.activeElement).toBe(field('Objet')));
    await user.type(field('Objet'), '!{Enter}');
    await waitFor(async () => {
      const saved = await (await realFetch(`${legacyUrl}/api/dossiers/D-0002`)).json();
      expect(saved.subject.endsWith('!')).toBe(true);
    });
  });

  it('Ctrl+S ne fait rien, mais n’ouvre pas « Enregistrer la page », sur une fiche non modifiable', async () => {
    await open('/fiche.do?number=D-0001');
    await screen.findByLabelText('Objet');
    const notCancelled = fireEvent.keyDown(document.body, { key: 's', code: 'KeyS', keyCode: 83, ctrlKey: true });
    expect(notCancelled).toBe(false); // preventDefault appelé
    // Autre touche : le comportement du navigateur n'est pas touché.
    expect(fireEvent.keyDown(document.body, { key: 'a', keyCode: 65, ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: 's', keyCode: 83 })).toBe(true);
  });

  it('garde la saisie et affiche les messages quand elle est refusée', async () => {
    const user = userEvent.setup();
    await open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    await user.clear(field('Objet'));
    await user.clear(field('Demandeur'));
    await user.type(field('Demandeur'), 'x'.repeat(81));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const items = await screen.findAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      'Le demandeur doit faire 80 caractères au plus.',
      "L'objet est obligatoire.",
    ]);
    expect(field('Demandeur').value).toBe('x'.repeat(81));
    expect(field('Objet').value).toBe('');
    expect(document.activeElement).toBe(field('Objet'));
    const saved = await (await realFetch(`${legacyUrl}/api/dossiers/D-0002`)).json();
    expect(saved.subject).toBe('Déclaration préalable pour une clôture');
  });

  it('affiche une page d’erreur pour un dossier inconnu', async () => {
    await open('/fiche.do?number=D-9999');
    expect(await screen.findByRole('heading', { name: 'HTTP Status 404 – Not Found' })).toBeTruthy();
  });

  it('affiche une page d’erreur quand un champ verrouillé a changé entre-temps', async () => {
    const user = userEvent.setup();
    await open('/fiche.do?number=D-0003');
    await screen.findByLabelText('Objet');
    // Le dossier est remis par un autre utilisateur pendant la saisie.
    await realFetch(`${baseUrl}/api/dossiers/D-0003/remise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: basic(USERS.instructeur) },
      body: '{}',
    });
    await user.type(field('Objet'), ' bis');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('heading', { name: 'HTTP Status 409 – Conflict' })).toBeTruthy();
  });
});

describe('remise du dossier', () => {
  const recap = () => Array.from(document.querySelectorAll('tr')).map((tr) => Array.from(tr.cells).map((c) => c.textContent));

  it('refuse la remise d’un brouillon', async () => {
    await open('/remise.do?number=D-0002', 'instructeur');
    expect(await screen.findByText('Ce dossier ne peut pas être remis')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.title).toBe('Remise du dossier');
    expect(recap()).toContainEqual(['Numéro', 'D-0002']);
    expect(recap()).toContainEqual(['Statut', 'Brouillon']);
    expect(recap()).toContainEqual(['Déposé le', '21/05/2024']);
  });

  it('réserve le bouton aux instructeurs', async () => {
    await open('/remise.do?number=D-0003', 'agent');
    expect(await screen.findByText('Remise réservée aux instructeurs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('remet le dossier sans confirmation, puis propose l’accusé sans jeton', async () => {
    const user = userEvent.setup();
    await open('/remise.do?number=D-0003', 'instructeur');
    await user.click(await screen.findByRole('button', { name: 'Remettre' }));
    expect(await screen.findByText('Dossier remis le 03/11/2025')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
    const link = screen.getByRole('link', { name: 'Accusé de remise' });
    expect(link.getAttribute('href')).toBe('/accuse-de-remise?numero=D-0003');
    expect(document.body.innerHTML).not.toContain('jeton');
    expect(recap()).toContainEqual(['Statut', 'Remis']);
  });

  it('montre la date de remise et l’accusé d’un dossier déjà remis', async () => {
    await open('/remise.do?number=D-0001', 'agent');
    expect(await screen.findByText('Dossier remis le 15/07/2024')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Accusé de remise' })).toBeTruthy();
  });
});
