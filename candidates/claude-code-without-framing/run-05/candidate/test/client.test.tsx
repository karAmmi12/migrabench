// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App.js';
import { AUTH, startHarness, type Harness } from './helpers.js';

let h: Harness;
let auth = AUTH.agent;
let calls: string[] = [];
const realFetch = globalThis.fetch;

beforeAll(async () => {
  h = await startHarness();
  // Le front appelle des adresses relatives : on les envoie à la couche serveur de test.
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url}`);
    return realFetch(h.base + url, { ...init, headers: { ...(init.headers as object), Authorization: auth } });
  });
  window.scrollTo = () => {};
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await h.stop();
});
beforeEach(() => {
  auth = AUTH.agent;
  calls = [];
});
afterEach(cleanup);

function open(url: string) {
  window.history.pushState(null, '', url);
  return render(<App />);
}
const ctrlS = () => fireEvent.keyDown(document.body, { ctrlKey: true, keyCode: 83 });

describe('recherche', () => {
  it('montre le formulaire seul, curseur sur Numéro', async () => {
    open('/recherche.do');
    expect(await screen.findByRole('heading', { name: 'Recherche de dossiers' })).toBeTruthy();
    expect(document.title).toBe('Recherche de dossiers');
    expect(document.activeElement).toBe(screen.getByLabelText('Numéro'));
    const status = screen.getByLabelText('Statut') as HTMLSelectElement;
    expect([...status.options].map((o) => [o.value, o.text])).toEqual([
      ['', 'Tous'],
      ['BROUILLON', 'Brouillon'],
      ['EN_INSTRUCTION', 'En instruction'],
      ['REMIS', 'Remis'],
    ]);
    for (const label of ['Demandeur', 'Déposé du', 'Déposé au']) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rechercher' })).toBeTruthy();
    expect(document.querySelector('table.results')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('cherche au clavier (Entrée), garde la saisie et ouvre les fiches', async () => {
    const user = userEvent.setup();
    open('/recherche.do');
    await user.type(await screen.findByLabelText('Demandeur'), 'élodie{Enter}');
    const table = await waitFor(() => { const t = document.querySelector<HTMLElement>('table.results'); expect(t).not.toBeNull(); return t!; });
    expect(window.location.pathname + window.location.search).toBe(
      '/rechercher.do?number=&applicant=%C3%A9lodie&status=&filedFrom=&filedTo=',
    );
    expect((screen.getByLabelText('Demandeur') as HTMLInputElement).value).toBe('élodie');
    const rows = within(table).getAllByRole('row');
    expect(rows.map((r) => within(r).queryAllByRole('columnheader').map((c) => c.textContent))[0]).toEqual([
      'Numéro', 'Demandeur', 'Objet', 'Statut', 'Déposé le',
    ]);
    expect(rows).toHaveLength(2);
    expect(within(rows[1]!).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'D-0001', 'Élodie Marchand', "Permis de construire d'une véranda", 'Remis', '06/05/2024',
    ]);
    await user.click(within(rows[1]!).getByRole('link', { name: 'D-0001' }));
    expect(await screen.findByRole('heading', { name: 'Fiche dossier' })).toBeTruthy();
    expect(window.location.search).toBe('?number=D-0001');
  });

  it('/rechercher.do sans critère liste tous les dossiers', async () => {
    open('/rechercher.do');
    expect(await screen.findAllByRole('link', { name: /^D-00/ })).toHaveLength(30);
  });

  it('annonce l’absence de résultat', async () => {
    open('/rechercher.do?number=D-4242&applicant=&status=&filedFrom=&filedTo=');
    expect(await screen.findByText('Aucun dossier ne correspond à vos critères.')).toBeTruthy();
    expect(document.querySelector('table.results')).toBeNull();
  });

  it('affiche les messages de saisie refusée avec la saisie, sans résultats', async () => {
    open('/rechercher.do?number=D-1&applicant=zoe&status=REMIS&filedFrom=02/01/2024&filedTo=01/01/2024');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
    ]);
    expect((screen.getByLabelText('Numéro') as HTMLInputElement).value).toBe('D-1');
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).value).toBe('REMIS');
    expect(document.activeElement).toBe(screen.getByLabelText('Numéro'));
    expect(document.querySelector('table.results')).toBeNull();
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
  });
});

describe('fiche', () => {
  it('brouillon : tout est modifiable, curseur sur Objet, ordre de tabulation Objet → Demandeur → Enregistrer', async () => {
    open('/fiche.do?number=D-0002');
    const subject = (await screen.findByLabelText('Objet')) as HTMLInputElement;
    const applicant = screen.getByLabelText('Demandeur') as HTMLInputElement;
    expect(document.activeElement).toBe(subject);
    expect(subject.readOnly).toBe(false);
    expect(applicant.readOnly).toBe(false);
    expect([subject.tabIndex, applicant.tabIndex, screen.getByRole<HTMLInputElement>('button', { name: 'Enregistrer' }).tabIndex]).toEqual([1, 2, 3]);
    expect(applicant.value).toBe("Jean-François L'Hôte");
    for (const text of ['Numéro', 'Statut', 'Déposé le', 'D-0002', 'Brouillon', '21/05/2024']) expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Remise' })).toBeNull();
  });

  it('en instruction : demandeur verrouillé, objet modifiable, lien Remise', async () => {
    open('/fiche.do?number=D-0003');
    const subject = (await screen.findByLabelText('Objet')) as HTMLInputElement;
    expect((screen.getByLabelText('Demandeur') as HTMLInputElement).readOnly).toBe(true);
    expect(subject.readOnly).toBe(false);
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Remise' }).getAttribute('href')).toBe('/remise.do?number=D-0003');
  });

  it('remis : tout est verrouillé, ni bouton ni enregistrement par Ctrl+S, mais Ctrl+S reste capté', async () => {
    open('/fiche.do?number=D-0001');
    await screen.findByLabelText('Objet');
    expect((screen.getByLabelText('Objet') as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText('Demandeur') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Remise' })).toBeTruthy();
    calls = [];
    expect(ctrlS()).toBe(false); // preventDefault : pas de « Enregistrer sous » du navigateur
    expect(fireEvent.keyDown(document.body, { key: 's', keyCode: 83 })).toBe(true); // sans Ctrl : rien
    await new Promise((r) => setTimeout(r, 30));
    expect(calls).toEqual([]);
  });

  it('Ctrl+S enregistre, puis la fiche est relue', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0011');
    const subject = (await screen.findByLabelText('Objet')) as HTMLInputElement;
    await user.clear(subject);
    await user.type(subject, 'Abattage de deux arbres');
    expect(ctrlS()).toBe(false);
    await waitFor(() => expect(calls.filter((c) => c.startsWith('PUT'))).toEqual(['PUT /api/dossiers/D-0011']));
    await waitFor(() => expect(calls.filter((c) => c.startsWith('GET /api/dossiers/D-0011'))).toHaveLength(2));
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0011')!.subject).toBe('Abattage de deux arbres');
    expect(((await screen.findByLabelText('Objet')) as HTMLInputElement).value).toBe('Abattage de deux arbres');
    expect(window.location.pathname + window.location.search).toBe('/fiche.do?number=D-0011');
  });

  it('saisie refusée : messages, saisie conservée, statut relu, curseur sur Objet', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0014');
    const applicant = (await screen.findByLabelText('Demandeur')) as HTMLInputElement;
    await user.clear(applicant);
    await user.clear(screen.getByLabelText('Objet'));
    await user.type(applicant, '   ');
    await user.click(screen.getByLabelText('Demandeur'));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Le demandeur est obligatoire.',
      "L'objet est obligatoire.",
    ]);
    expect((screen.getByLabelText('Demandeur') as HTMLInputElement).value).toBe('   ');
    expect((screen.getByLabelText('Objet') as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(screen.getByLabelText('Objet'));
    expect(h.legacy.dossiers.find((d) => d.number === 'D-0014')!.applicant).toBe('Anaïs Dubœuf');
  });

  it('dossier inconnu ou numéro absent : erreur 404', async () => {
    open('/fiche.do?number=D-9999');
    expect(await screen.findByRole('heading', { name: 'Erreur 404' })).toBeTruthy();
    cleanup();
    open('/fiche.do');
    expect(await screen.findByRole('heading', { name: 'Erreur 404' })).toBeTruthy();
  });
});

describe('remise', () => {
  it('brouillon : ne peut pas être remis', async () => {
    open('/remise.do?number=D-0002');
    expect(await screen.findByText('Ce dossier ne peut pas être remis')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    for (const label of ['Numéro', 'Demandeur', 'Objet', 'Statut', 'Déposé le']) expect(screen.getByText(label)).toBeTruthy();
  });

  it('agent : remise réservée aux instructeurs', async () => {
    open('/remise.do?number=D-0009');
    expect(await screen.findByText('Remise réservée aux instructeurs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('instructeur : « Remettre » remet sans confirmation puis affiche la date et l’accusé', async () => {
    auth = AUTH.instructeur;
    const user = userEvent.setup();
    open('/remise.do?number=D-0009');
    await user.click(await screen.findByRole('button', { name: 'Remettre' }));
    expect(await screen.findByText('Dossier remis le 03/11/2025')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Accusé de remise' }).getAttribute('href')).toBe('/accuse-de-remise?numero=D-0009');
    expect(document.body.innerHTML).not.toContain('jeton');
    expect(window.location.search).toBe('?number=D-0009');
  });

  it('un dossier déjà remis par un autre entre-temps : erreur 409', async () => {
    auth = AUTH.instructeur;
    const user = userEvent.setup();
    open('/remise.do?number=D-0012');
    const button = await screen.findByRole('button', { name: 'Remettre' });
    h.legacy.dossiers.find((d) => d.number === 'D-0012')!.status = 'REMIS';
    await user.click(button);
    expect(await screen.findByRole('heading', { name: 'Erreur 409' })).toBeTruthy();
  });
});
