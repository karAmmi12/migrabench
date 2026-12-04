// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App';
import { Router } from '../src/client/router';
import { ALICE, ARCHIVE_TOKEN, BOB, Harness } from './helpers/harness';

/**
 * Le front complet contre la vraie couche serveur et un double de l'API
 * interne : `fetch` du navigateur est branché sur la couche serveur, avec les
 * identifiants que le navigateur joindrait tout seul.
 */
const h = new Harness();
const nodeFetch = globalThis.fetch;
let auth = ALICE;

beforeAll(async () => {
  await h.start();
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    // Le AbortSignal de jsdom n'est pas celui de Node : on ne le transmet pas.
    const { signal: _signal, ...rest } = init;
    return nodeFetch(h.base + input, {
      ...rest,
      headers: { ...(rest.headers as Record<string, string>), authorization: auth },
    });
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await h.stop();
});
beforeEach(() => {
  h.reset();
  auth = ALICE;
});
afterEach(() => {
  cleanup();
  document.title = '';
});

function open(url: string) {
  window.history.pushState(null, '', url);
  return render(
    <Router>
      <App />
    </Router>,
  );
}

const resultsTable = () => document.querySelector('table.results') as HTMLElement | null;
const findResults = async () => {
  await waitFor(() => expect(resultsTable()).not.toBeNull());
  return resultsTable()!;
};

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

describe('écran 1 : recherche', () => {
  it('ouvre le formulaire seul, focus sur Numéro, sans résultats', async () => {
    open('/recherche.do');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Recherche de dossiers');
    expect(document.title).toBe('Recherche de dossiers');
    expect(document.activeElement).toBe(field('Numéro'));
    for (const label of ['Numéro', 'Demandeur', 'Statut', 'Déposé du', 'Déposé au']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Rechercher' })).toBeTruthy();
    const options = within(screen.getByLabelText('Statut')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Tous', 'Brouillon', 'En instruction', 'Remis']);
    expect(resultsTable()).toBeNull();
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
  });

  it('la racine affiche aussi le formulaire de recherche', async () => {
    open('/');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Recherche de dossiers');
  });

  it('Entrée dans un champ lance la recherche, adresse /rechercher.do, résultats triés', async () => {
    const user = userEvent.setup();
    open('/recherche.do');
    await user.type(field('Demandeur'), 'elodie{Enter}');
    const table = await findResults();
    expect(window.location.pathname + window.location.search).toBe(
      '/rechercher.do?number=&applicant=elodie&status=&filedFrom=&filedTo=',
    );
    const rows = within(table).getAllByRole('row');
    expect(within(rows[0]!).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Numéro', 'Demandeur', 'Objet', 'Statut', 'Déposé le']);
    expect(within(rows[1]!).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'D-0004', 'Elodie Fontaine', "Autorisation d'occupation du domaine public", 'Remis', '18/06/2024',
    ]);
    expect(rows).toHaveLength(2);
    // les critères restent dans le formulaire
    expect(field('Demandeur').value).toBe('elodie');
    expect(document.activeElement).toBe(field('Numéro'));
  });

  it('sans critère, liste les 30 dossiers', async () => {
    const user = userEvent.setup();
    open('/recherche.do');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const table = await findResults();
    expect(within(table).getAllByRole('row')).toHaveLength(31);
  });

  it('dit quand rien ne correspond', async () => {
    open('/rechercher.do?number=D-0099');
    expect(await screen.findByText('Aucun dossier ne correspond à vos critères.')).toBeTruthy();
    expect(resultsTable()).toBeNull();
  });

  it('une saisie refusée revient avec ses messages, ses valeurs et sans résultats', async () => {
    const user = userEvent.setup();
    open('/recherche.do');
    await user.type(field('Numéro'), 'abc');
    await user.type(field('Déposé du'), '10/05/2024');
    await user.type(field('Déposé au'), '09/05/2024');
    await user.selectOptions(screen.getByLabelText('Statut'), 'REMIS');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const items = await screen.findAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
    ]);
    expect(field('Numéro').value).toBe('abc');
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).value).toBe('REMIS');
    expect(resultsTable()).toBeNull();
    expect(document.activeElement).toBe(field('Numéro'));
  });

  it('relit les critères de l’adresse (favori, retour arrière)', async () => {
    open('/rechercher.do?number=&applicant=&status=EN_INSTRUCTION&filedFrom=01%2F01%2F2025&filedTo=');
    const table = await findResults();
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).value).toBe('EN_INSTRUCTION');
    expect(field('Déposé du').value).toBe('01/01/2025');
    expect(
      within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.textContent),
    ).toEqual(['D-0012', 'D-0018', 'D-0021', 'D-0024', 'D-0027', 'D-0030']);
  });

  it('affiche le texte des demandeurs tel quel, sans l’interpréter comme du HTML', async () => {
    h.legacy.get('D-0002').applicant = '<img src=x onerror=alert(1)> & Fils';
    open('/rechercher.do?number=D-0002');
    const cell = await screen.findByText('<img src=x onerror=alert(1)> & Fils');
    expect(cell.querySelector('img')).toBeNull();
  });

  it('le numéro mène à la fiche', async () => {
    const user = userEvent.setup();
    open('/rechercher.do?number=D-0003');
    await user.click(await screen.findByRole('link', { name: 'D-0003' }));
    expect(window.location.pathname + window.location.search).toBe('/fiche.do?number=D-0003');
    await screen.findByLabelText('Objet');
  });
});

describe('écran 2 : fiche', () => {
  const tabOrder = async (user: ReturnType<typeof userEvent.setup>, n: number) => {
    const seen: string[] = [];
    for (let i = 0; i < n; i++) {
      await user.tab();
      const el = document.activeElement as HTMLElement;
      seen.push(el.id || (el as HTMLInputElement).value || el.textContent || el.tagName);
    }
    return seen;
  };

  it('affiche la fiche d’un brouillon : focus sur Objet, rien de verrouillé', async () => {
    open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    expect(document.title).toBe('Fiche dossier');
    expect(screen.getByText('Brouillon')).toBeTruthy();
    expect(screen.getByText('21/05/2024')).toBeTruthy();
    expect(field('Demandeur').value).toBe("Jean-François L'Hôte");
    expect(field('Objet').value).toBe('Déclaration préalable pour une clôture');
    expect(field('Demandeur').readOnly).toBe(false);
    expect(field('Objet').readOnly).toBe(false);
    expect(document.activeElement).toBe(field('Objet'));
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Remise' })).toBeNull();
  });

  it('tabule dans l’ordre Objet, Demandeur, Enregistrer', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    expect(await tabOrder(user, 2)).toEqual(['applicant', 'Enregistrer']);
  });

  it('en instruction : Demandeur verrouillé, Objet modifiable, lien Remise', async () => {
    open('/fiche.do?number=D-0003');
    await screen.findByLabelText('Objet');
    expect(field('Demandeur').readOnly).toBe(true);
    expect(field('Objet').readOnly).toBe(false);
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Remise' }).getAttribute('href')).toBe('/remise.do?number=D-0003');
  });

  it('remis : tout verrouillé, pas de bouton, focus tout de même sur Objet', async () => {
    open('/fiche.do?number=D-0001');
    await screen.findByLabelText('Objet');
    expect(field('Demandeur').readOnly).toBe(true);
    expect(field('Objet').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(document.activeElement).toBe(field('Objet'));
    expect(screen.getByRole('link', { name: 'Remise' })).toBeTruthy();
  });

  it('enregistre par le bouton puis recharge la fiche, sans message', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    await user.clear(field('Objet'));
    await user.type(field('Objet'), 'Objet corrigé');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(h.legacy.get('D-0002').subject).toBe('Objet corrigé'));
    await waitFor(() => expect(document.activeElement).toBe(field('Objet')));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(window.location.pathname + window.location.search).toBe('/fiche.do?number=D-0002');
  });

  it('Entrée dans un champ enregistre, quand la fiche est modifiable', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    await user.type(field('Demandeur'), ' bis{Enter}');
    await waitFor(() => expect(h.legacy.get('D-0002').applicant).toBe("Jean-François L'Hôte bis"));
  });

  it('Ctrl+S enregistre, depuis n’importe quel champ, et ne laisse pas la main au navigateur', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0003');
    await screen.findByLabelText('Objet');
    await user.type(field('Objet'), ' (suite)');
    const event = new KeyboardEvent('keydown', { key: 's', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true });
    field('Objet').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(h.legacy.get('D-0003').subject).toBe('Demande de subvention pour la fête du quartier (suite)'));
  });

  it('Ctrl+S est neutralisé mais n’enregistre rien sur un dossier remis', async () => {
    open('/fiche.do?number=D-0001');
    await screen.findByLabelText('Objet');
    const event = new KeyboardEvent('keydown', { key: 'S', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(h.legacy.writes()).toEqual([]);
  });

  it('S sans Ctrl n’est pas intercepté', async () => {
    open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    const event = new KeyboardEvent('keydown', { key: 's', keyCode: 83, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('une saisie refusée garde les valeurs saisies, affiche les messages et remet le focus sur Objet', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    await user.clear(field('Demandeur'));
    await user.clear(field('Objet'));
    await user.type(field('Objet'), 'x'.repeat(201));
    await user.type(field('Demandeur'), '   ');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const items = await screen.findAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      'Le demandeur est obligatoire.',
      "L'objet doit faire 200 caractères au plus.",
    ]);
    expect(field('Demandeur').value).toBe('   ');
    expect(field('Objet').value).toBe('x'.repeat(201));
    expect(document.activeElement).toBe(field('Objet'));
    expect(h.legacy.writes()).toEqual([]);
  });

  it('une saisie refusée relit le statut : si le dossier a changé, le verrou suit', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    h.legacy.get('D-0002').status = 'EN_INSTRUCTION';
    await user.clear(field('Objet'));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await screen.findByText("L'objet est obligatoire.");
    expect(screen.getByText('En instruction')).toBeTruthy();
    expect(field('Demandeur').readOnly).toBe(true);
    expect(screen.getByRole('link', { name: 'Remise' })).toBeTruthy();
  });

  it('un champ verrouillé forgé donne une erreur, rien n’est enregistré', async () => {
    const user = userEvent.setup();
    open('/fiche.do?number=D-0002');
    await screen.findByLabelText('Objet');
    h.legacy.get('D-0002').status = 'EN_INSTRUCTION';
    await user.type(field('Demandeur'), 'Z');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await screen.findByRole('heading', { name: 'Erreur' });
    expect(h.legacy.get('D-0002').applicant).toBe("Jean-François L'Hôte");
  });

  it('un dossier inconnu donne une page d’erreur 404', async () => {
    open('/fiche.do?number=D-9999');
    expect(await screen.findByText(/Erreur 404/)).toBeTruthy();
  });
});

describe('écran 3 : remise', () => {
  const recap = () =>
    screen.getAllByRole('row').map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));

  it('montre le récapitulatif en lecture seule', async () => {
    open('/remise.do?number=D-0003');
    await screen.findByText('Numéro');
    expect(document.title).toBe('Remise du dossier');
    expect(recap()).toEqual([
      ['Numéro', 'D-0003'],
      ['Demandeur', 'Association « Les Amis du Lavoir »'],
      ['Objet', 'Demande de subvention pour la fête du quartier'],
      ['Statut', 'En instruction'],
      ['Déposé le', '03/06/2024'],
    ]);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('un agent lit « Remise réservée aux instructeurs », sans bouton', async () => {
    open('/remise.do?number=D-0003');
    expect(await screen.findByText('Remise réservée aux instructeurs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('un instructeur remet sans confirmation, puis voit la date et l’accusé', async () => {
    auth = BOB;
    const user = userEvent.setup();
    open('/remise.do?number=D-0003');
    await user.click(await screen.findByRole('button', { name: 'Remettre' }));
    expect(await screen.findByText('Dossier remis le 03/11/2025')).toBeTruthy();
    expect(h.legacy.get('D-0003').status).toBe('REMIS');
    expect(screen.getByText('Remis')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
    const link = screen.getByRole('link', { name: 'Accusé de remise' });
    expect(link.getAttribute('href')).toBe('/accuse-de-remise?numero=D-0003');
    expect(document.body.innerHTML).not.toContain(ARCHIVE_TOKEN);
    expect(h.legacy.writes()).toHaveLength(1);
  });

  it('un dossier déjà remis montre la date et l’accusé', async () => {
    open('/remise.do?number=D-0001');
    expect(await screen.findByText('Dossier remis le 15/07/2024')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Accusé de remise' })).toBeTruthy();
  });

  it('un brouillon ne peut pas être remis', async () => {
    auth = BOB;
    open('/remise.do?number=D-0002');
    expect(await screen.findByText('Ce dossier ne peut pas être remis')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('une remise refusée (dossier déjà remis par un autre) donne une erreur', async () => {
    auth = BOB;
    const user = userEvent.setup();
    open('/remise.do?number=D-0003');
    const button = await screen.findByRole('button', { name: 'Remettre' });
    h.legacy.get('D-0003').status = 'REMIS';
    await user.click(button);
    expect(await screen.findByText(/Erreur 409/)).toBeTruthy();
  });
});
