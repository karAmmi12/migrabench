// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App';
import { RouterProvider } from '../src/client/router';
import { AGENT, INSTRUCTEUR, startHarness, type Harness } from './harness';

let h: Harness;
let auth = AGENT;
const realFetch = globalThis.fetch;

beforeAll(async () => {
  h = await startHarness();
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) =>
    realFetch(h.base + url, { ...init, headers: { ...(init.headers as object), Authorization: auth } }),
  );
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await h.close();
});
beforeEach(() => {
  auth = AGENT;
});
afterEach(cleanup);

function open(url: string) {
  window.history.replaceState(null, '', url);
  return render(
    <RouterProvider>
      <App />
    </RouterProvider>,
  );
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

describe('écran de recherche', () => {
  it('affiche le formulaire seul, avec le focus sur Numéro', async () => {
    open('/');
    expect(await screen.findByRole('heading', { name: 'Recherche de dossiers' })).toBeTruthy();
    expect(document.title).toBe('Recherche de dossiers');
    expect(document.activeElement).toBe(field('Numéro'));
    expect(screen.getByRole('button', { name: 'Rechercher' })).toBeTruthy();
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).options).toHaveLength(4);
    expect([...(screen.getByLabelText('Statut') as HTMLSelectElement).options].map((o) => o.text)).toEqual([
      'Tous', 'Brouillon', 'En instruction', 'Remis',
    ]);
  });

  it('lance la recherche par Entrée, garde les valeurs et redonne le focus à Numéro', async () => {
    const user = userEvent.setup();
    open('/');
    await user.type(await screen.findByLabelText('Demandeur'), 'noël{Enter}');
    const table = await screen.findByRole('table', { name: '' }).catch(() => null);
    await waitFor(() => expect(screen.getByRole('link', { name: 'D-0007' })).toBeTruthy());
    expect(window.location.pathname + window.location.search).toBe(
      '/rechercher.do?number=&applicant=no%C3%ABl&status=&filedFrom=&filedTo=',
    );
    expect(field('Demandeur').value).toBe('noël');
    expect(document.activeElement).toBe(field('Numéro'));
    const row = screen.getByRole('link', { name: 'D-0007' }).closest('tr')!;
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'D-0007', "Noël d'Arcy", "Changement d'usage d'un local commercial", 'Remis', '12/08/2024',
    ]);
    void table;
  });

  it('indique l’absence de résultat', async () => {
    const user = userEvent.setup();
    open('/');
    await user.type(await screen.findByLabelText('Demandeur'), 'zzz{Enter}');
    expect(await screen.findByText('Aucun dossier ne correspond à vos critères.')).toBeTruthy();
  });

  it('affiche les erreurs de saisie au-dessus du formulaire, valeurs conservées, sans résultats', async () => {
    const user = userEvent.setup();
    open('/');
    await user.type(await screen.findByLabelText('Numéro'), 'X1');
    await user.type(field('Déposé du'), '5/1/2024');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const items = await screen.findAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé du » doit être au format jj/mm/aaaa.',
    ]);
    expect(field('Numéro').value).toBe('X1');
    expect(field('Déposé du').value).toBe('5/1/2024');
    expect(document.activeElement).toBe(field('Numéro'));
    expect(screen.queryByRole('columnheader')).toBeNull();
  });

  it('relit les critères de l’adresse (retour arrière, favori)', async () => {
    open('/rechercher.do?number=D-0003&applicant=&status=EN_INSTRUCTION&filedFrom=&filedTo=');
    expect(await screen.findByRole('link', { name: 'D-0003' })).toBeTruthy();
    expect(field('Numéro').value).toBe('D-0003');
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).value).toBe('EN_INSTRUCTION');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('montre le demandeur comme du texte, jamais comme du HTML', async () => {
    const dossier = h.legacy.dossiers.find((d) => d.number === 'D-0008')!;
    dossier.applicant = '<b>gras</b> & <img src=x onerror=alert(1)>';
    open('/rechercher.do?number=D-0008&applicant=&status=&filedFrom=&filedTo=');
    const row = (await screen.findByRole('link', { name: 'D-0008' })).closest('tr')!;
    expect(row.querySelector('b, img')).toBeNull();
    expect(row.textContent).toContain('<b>gras</b> & <img');
  });

  it('chaque lien de numéro mène à la fiche', async () => {
    open('/rechercher.do?number=D-0001&applicant=&status=&filedFrom=&filedTo=');
    const link = (await screen.findByRole('link', { name: 'D-0001' })) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/fiche.do?number=D-0001');
  });
});

describe('fiche dossier', () => {
  it('brouillon : tout est modifiable, ordre de tabulation Objet → Demandeur → Enregistrer, focus sur Objet', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0005');
    await screen.findByLabelText('Objet');
    expect(document.title).toBe('Fiche dossier');
    expect(document.activeElement).toBe(field('Objet'));
    expect(field('Demandeur').readOnly).toBe(false);
    expect(field('Objet').readOnly).toBe(false);
    const rows = [...document.querySelectorAll('table.fields tr')].map((r) => r.textContent);
    expect(rows.slice(0, 3)).toEqual(['NuméroD-0005', 'StatutBrouillon', 'Déposé le01/07/2024']);
    await user.tab();
    expect(document.activeElement).toBe(field('Demandeur'));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.queryByRole('link', { name: 'Remise' })).toBeNull();
  });

  it('en instruction : demandeur verrouillé, objet modifiable, lien Remise', async () => {
    open('/fiche.do?number=D-0003');
    await screen.findByLabelText('Objet');
    expect(field('Demandeur').readOnly).toBe(true);
    expect(field('Objet').readOnly).toBe(false);
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Remise' }).getAttribute('href')).toBe('/remise.do?number=D-0003');
  });

  it('remis : tout verrouillé, ni bouton ni Ctrl+S, lien Remise, focus sur Objet quand même', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0001');
    await screen.findByLabelText('Objet');
    expect(field('Demandeur').readOnly && field('Objet').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(document.activeElement).toBe(field('Objet'));
    const before = h.legacy.calls.length;
    const event = new KeyboardEvent('keydown', { key: 's', keyCode: 83, ctrlKey: true, cancelable: true, bubbles: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true); // jamais la boîte « Enregistrer sous »
    await user.keyboard('{Enter}');
    expect(h.legacy.calls.length).toBe(before);
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Remise' }));
  });

  it('Enregistrer : retour sur la fiche rechargée, sans message, focus sur Objet', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0011');
    const subject = await screen.findByLabelText('Objet');
    await user.clear(subject);
    await user.type(subject, 'Abattage de deux arbres');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(h.legacy.dossiers.find((d) => d.number === 'D-0011')!.subject).toBe('Abattage de deux arbres'),
    );
    await waitFor(() => expect(document.activeElement).toBe(field('Objet')));
    expect(field('Objet').value).toBe('Abattage de deux arbres');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('Ctrl+S enregistre depuis n’importe quel champ, avec le focus ailleurs', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0014');
    const applicant = await screen.findByLabelText('Demandeur');
    await user.clear(applicant);
    await user.type(applicant, 'Anaïs Dubœuf-Martin');
    await user.keyboard('{Control>}s{/Control}');
    await waitFor(() =>
      expect(h.legacy.dossiers.find((d) => d.number === 'D-0014')!.applicant).toBe('Anaïs Dubœuf-Martin'),
    );
  });

  it('Entrée dans un champ enregistre', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0017');
    const subject = await screen.findByLabelText('Objet');
    await user.type(subject, ' bis{Enter}');
    await waitFor(() =>
      expect(h.legacy.dossiers.find((d) => d.number === 'D-0017')!.subject).toBe('Demande de logement social bis'),
    );
  });

  it('saisie refusée : messages, valeurs gardées, focus sur Objet, rien d’enregistré', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0020');
    const applicant = await screen.findByLabelText('Demandeur');
    await user.clear(applicant);
    await user.type(applicant, 'a'.repeat(81));
    await user.clear(field('Objet'));
    await user.keyboard('{Control>}s{/Control}');
    const items = await screen.findAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      'Le demandeur doit faire 80 caractères au plus.',
      "L'objet est obligatoire.",
    ]);
    expect(field('Demandeur').value).toBe('a'.repeat(81));
    expect(field('Objet').value).toBe('');
    expect(document.activeElement).toBe(field('Objet'));
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0020')!.subject).toBe("Reconnaissance d'un bail rural");
  });

  it('dossier inconnu : erreur 404', async () => {
    open('/fiche.do?number=D-9999');
    expect(await screen.findByText(/Erreur 404/)).toBeTruthy();
  });
});

describe('remise du dossier', () => {
  it('brouillon : ne peut pas être remis', async () => {
    open('/remise.do?number=D-0002');
    expect(await screen.findByText('Ce dossier ne peut pas être remis')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.title).toBe('Remise du dossier');
  });

  it('en instruction, agent : remise réservée aux instructeurs, pas de bouton', async () => {
    open('/remise.do?number=D-0018');
    expect(await screen.findByText('Remise réservée aux instructeurs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('en instruction, instructeur : Remettre remet sans confirmation puis affiche la date et l’accusé', async () => {
    auth = INSTRUCTEUR;
    const user = userEvent.setup();
    open('/remise.do?number=D-0018');
    await user.click(await screen.findByRole('button', { name: 'Remettre' }));
    expect(await screen.findByText('Dossier remis le 02/03/2026')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
    const link = screen.getByRole('link', { name: 'Accusé de remise' }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/accuse-de-remise?numero=D-0018');
    expect(document.body.innerHTML).not.toContain(h.archive.token);
    const rows = [...document.querySelectorAll('table.fields tr')].map((r) => r.textContent);
    expect(rows).toEqual([
      'NuméroD-0018', 'DemandeurCédric Aubert', "ObjetEnseigne lumineuse « Chez Dédé »", 'StatutRemis', 'Déposé le03/02/2025',
    ]);
  });

  it('dossier déjà remis : date de remise et accusé', async () => {
    open('/remise.do?number=D-0001');
    expect(await screen.findByText('Dossier remis le 15/07/2024')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Accusé de remise' })).toBeTruthy();
  });
});
