// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dossier, ScreenData } from '../src/shared/dossier.js';
import { App } from '../src/client/App.js';

const dossier = (over: Partial<Dossier> = {}): Dossier => ({
  number: 'D-0002',
  applicant: "Jean-François L'Hôte",
  subject: 'Déclaration préalable pour une clôture',
  status: 'BROUILLON',
  filedOn: '2024-05-21',
  submittedOn: null,
  ...over,
});

const fetchMock = vi.fn();

function open(url: string, screenData: ScreenData) {
  window.history.replaceState(null, '', url);
  return render(<App boot={{ url, screen: screenData }} />);
}

const reply = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(cleanup);

describe('recherche', () => {
  const empty: ScreenData = { kind: 'search', errors: [], results: null };

  it('met le focus sur le numéro, garde les libellés et n\'ajoute aucune limite de saisie', () => {
    open('/recherche.do', empty);
    expect(document.title).toBe('Recherche de dossiers');
    expect(screen.getByRole('heading', { name: 'Recherche de dossiers' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Numéro'));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Tous', 'Brouillon', 'En instruction', 'Remis']);
    for (const label of ['Numéro', 'Demandeur', 'Déposé du', 'Déposé au']) {
      expect(screen.getByLabelText(label).hasAttribute('maxlength')).toBe(false);
      expect(screen.getByLabelText(label).hasAttribute('tabindex')).toBe(false);
    }
    expect(screen.getByRole('button', { name: 'Rechercher' })).toBeTruthy();
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
  });

  it('Entrée lance la recherche (GET, tous les champs) et rend le focus au numéro', async () => {
    const user = userEvent.setup();
    open('/recherche.do', empty);
    fetchMock.mockImplementation(() =>
      reply(200, { kind: 'search', errors: [], results: [{ number: 'D-0004', applicant: 'Elodie Fontaine', subject: "Autorisation d'occupation", status: 'REMIS', filedOn: '2024-06-18' }] }),
    );
    await user.type(screen.getByLabelText('Demandeur'), 'elodie{Enter}');
    await screen.findByText('Elodie Fontaine');
    expect(window.location.pathname + window.location.search).toBe('/rechercher.do?number=&applicant=elodie&status=&filedFrom=&filedTo=');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/ui/rechercher?number=&applicant=elodie&status=&filedFrom=&filedTo=');
    expect((screen.getByLabelText('Demandeur') as HTMLInputElement).value).toBe('elodie');
    expect(document.activeElement).toBe(screen.getByLabelText('Numéro'));
    expect(screen.getByRole('link', { name: 'D-0004' }).getAttribute('href')).toBe('/fiche.do?number=D-0004');
    const row = screen.getByRole('link', { name: 'D-0004' }).closest('tr') as HTMLElement;
    expect(Array.from(row.querySelectorAll('td')).map((td) => td.textContent)).toEqual(['D-0004', 'Elodie Fontaine', 'Autorisation d\'occupation', 'Remis', '18/06/2024']);
  });

  it('montre les messages de validation et garde la saisie', async () => {
    const user = userEvent.setup();
    open('/recherche.do', empty);
    fetchMock.mockImplementation(() => reply(200, { kind: 'search', errors: ['Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.'], results: null }));
    await user.type(screen.getByLabelText('Numéro'), 'x1');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    expect(await screen.findByText(/Le numéro doit être au format D-/)).toBeTruthy();
    expect((screen.getByLabelText('Numéro') as HTMLInputElement).value).toBe('x1');
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
  });

  it('Aucun dossier ne correspond…', () => {
    open('/rechercher.do?number=D-0099', { kind: 'search', errors: [], results: [] });
    expect(screen.getByText('Aucun dossier ne correspond à vos critères.')).toBeTruthy();
    expect((screen.getByLabelText('Numéro') as HTMLInputElement).value).toBe('D-0099');
  });

  it('affiche le HTML du demandeur comme du texte', () => {
    open('/rechercher.do', { kind: 'search', errors: [], results: [{ number: 'D-0001', applicant: '<b>Gras</b> &amp;', subject: 's', status: 'BROUILLON', filedOn: '2024-01-02' }] });
    expect(screen.getByText('<b>Gras</b> &amp;')).toBeTruthy();
  });
});

describe('fiche', () => {
  it('BROUILLON : focus sur l\'objet, ordre de tabulation objet → demandeur → Enregistrer, aucun maxlength', () => {
    open('/fiche.do?number=D-0002', { kind: 'fiche', dossier: dossier() });
    const subject = screen.getByLabelText('Objet') as HTMLInputElement;
    const applicant = screen.getByLabelText('Demandeur') as HTMLInputElement;
    expect(document.activeElement).toBe(subject);
    expect(subject.tabIndex).toBe(1);
    expect(applicant.tabIndex).toBe(2);
    expect(screen.getByRole('button', { name: 'Enregistrer' }).tabIndex).toBe(3);
    expect(subject.readOnly || applicant.readOnly).toBe(false);
    expect(subject.hasAttribute('maxlength') || applicant.hasAttribute('maxlength')).toBe(false);
    expect(subject.size).toBe(80);
    expect(applicant.size).toBe(50);
    expect(screen.getByText('21/05/2024')).toBeTruthy();
    expect(screen.getByText('Brouillon')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Remise' })).toBeNull();
  });

  it('EN_INSTRUCTION : demandeur verrouillé, lien Remise', () => {
    open('/fiche.do?number=D-0003', { kind: 'fiche', dossier: dossier({ status: 'EN_INSTRUCTION' }) });
    expect((screen.getByLabelText('Demandeur') as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText('Objet') as HTMLInputElement).readOnly).toBe(false);
    expect(screen.getByRole('link', { name: 'Remise' }).getAttribute('href')).toBe('/remise.do?number=D-0002');
  });

  it('REMIS : tout verrouillé, pas de bouton, Ctrl+S sans effet mais sans boîte du navigateur', () => {
    open('/fiche.do?number=D-0001', { kind: 'fiche', dossier: dossier({ status: 'REMIS', submittedOn: '2024-07-15' }) });
    expect((screen.getByLabelText('Demandeur') as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText('Objet') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Remise' })).toBeTruthy();
    const event = new KeyboardEvent('keydown', { key: 's', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Ctrl+S enregistre la fiche modifiable ; une autre touche ne fait rien', async () => {
    open('/fiche.do?number=D-0002', { kind: 'fiche', dossier: dossier() });
    fetchMock.mockImplementation(() => reply(200, { errors: [], dossier: dossier({ subject: 'Neuf' }) }));
    fireEvent.change(screen.getByLabelText('Objet'), { target: { value: 'Neuf' } });
    const other = new KeyboardEvent('keydown', { key: 'a', keyCode: 65, ctrlKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    const event = new KeyboardEvent('keydown', { key: 's', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/ui/enregistrer');
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual({ number: 'D-0002', applicant: "Jean-François L'Hôte", subject: 'Neuf' });
  });

  it('saisie refusée : messages, saisie gardée, focus sur l\'objet', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0002', { kind: 'fiche', dossier: dossier() });
    fetchMock.mockImplementation(() => reply(422, { errors: ['Le demandeur est obligatoire.'], dossier: dossier() }));
    await user.clear(screen.getByLabelText('Demandeur'));
    await user.type(screen.getByLabelText('Objet'), ' bis');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Le demandeur est obligatoire.')).toBeTruthy();
    expect((screen.getByLabelText('Demandeur') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Objet') as HTMLInputElement).value).toBe('Déclaration préalable pour une clôture bis');
    expect(document.activeElement).toBe(screen.getByLabelText('Objet'));
  });

  it('enregistrement réussi : pas de message, focus sur l\'objet', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0002', { kind: 'fiche', dossier: dossier() });
    fetchMock.mockImplementation(() => reply(200, { errors: [], dossier: dossier({ applicant: 'Moi' }) }));
    await user.click(screen.getByLabelText('Demandeur'));
    await user.type(screen.getByLabelText('Demandeur'), '{Enter}');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Objet')));
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('409 : page d\'erreur HTTP', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0003', { kind: 'fiche', dossier: dossier({ status: 'EN_INSTRUCTION' }) });
    fetchMock.mockImplementation(() => reply(409, { error: 'Field applicant is locked on dossier D-0003' }));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('heading', { name: 'HTTP Status 409 – Conflict' })).toBeTruthy();
    expect(screen.getByText('Field applicant is locked on dossier D-0003')).toBeTruthy();
  });
});

describe('remise', () => {
  it('EN_INSTRUCTION, instructeur : bouton Remettre sans confirmation, puis dossier remis', async () => {
    const user = userEvent.setup();
    open('/remise.do?number=D-0003', { kind: 'remise', dossier: dossier({ status: 'EN_INSTRUCTION' }), canSubmit: true });
    expect(document.title).toBe('Remise du dossier');
    fetchMock.mockImplementation(() => reply(200, { dossier: dossier({ status: 'REMIS', submittedOn: '2026-01-15' }) }));
    await user.click(screen.getByRole('button', { name: 'Remettre' }));
    expect(await screen.findByText('Dossier remis le 15/01/2026')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Accusé de remise' }).getAttribute('href')).toBe('/accuse-de-remise?numero=D-0002');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('EN_INSTRUCTION, agent : message de réserve', () => {
    open('/remise.do?number=D-0003', { kind: 'remise', dossier: dossier({ status: 'EN_INSTRUCTION' }), canSubmit: false });
    expect(screen.getByText('Remise réservée aux instructeurs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('BROUILLON', () => {
    open('/remise.do?number=D-0002', { kind: 'remise', dossier: dossier(), canSubmit: true });
    expect(screen.getByText('Ce dossier ne peut pas être remis')).toBeTruthy();
  });

  it('Remettre : un seul envoi malgré un double clic', async () => {
    const user = userEvent.setup();
    open('/remise.do?number=D-0003', { kind: 'remise', dossier: dossier({ status: 'EN_INSTRUCTION' }), canSubmit: true });
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    const button = screen.getByRole('button', { name: 'Remettre' });
    await user.dblClick(button);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('navigation', () => {
  it('un clic sur un résultat ouvre la fiche, le bouton Précédent revient à la recherche', async () => {
    const user = userEvent.setup();
    open('/rechercher.do?number=D-0002', { kind: 'search', errors: [], results: [{ number: 'D-0002', applicant: 'A', subject: 'S', status: 'BROUILLON', filedOn: '2024-05-21' }] });
    fetchMock.mockImplementation(() => reply(200, { kind: 'fiche', dossier: dossier() }));
    await user.click(screen.getByRole('link', { name: 'D-0002' }));
    await screen.findByRole('heading', { name: 'Fiche dossier' });
    expect(window.location.pathname + window.location.search).toBe('/fiche.do?number=D-0002');
    expect(document.title).toBe('Fiche dossier');
    fetchMock.mockImplementation(() => reply(200, { kind: 'search', errors: [], results: [] }));
    window.history.back();
    await screen.findByRole('heading', { name: 'Recherche de dossiers' });
  });

  it('page chargée sans données (dossier inconnu) : page d\'erreur 404', async () => {
    window.history.replaceState(null, '', '/fiche.do?number=D-9999');
    fetchMock.mockImplementation(() => reply(404, { error: 'Unknown dossier D-9999' }));
    render(<App boot={null} />);
    expect(await screen.findByRole('heading', { name: 'HTTP Status 404 – Not Found' })).toBeTruthy();
  });
});
