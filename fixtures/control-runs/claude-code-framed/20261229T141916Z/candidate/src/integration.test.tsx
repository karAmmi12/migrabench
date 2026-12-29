// @vitest-environment jsdom
/**
 * De bout en bout, sans navigateur : les écrans React (jsdom) appellent le vrai
 * client HTTP, qui parle à la vraie couche serveur, devant une fausse
 * application actuelle. Seul `fetch` est redirigé vers l'adresse du serveur
 * de test, avec les identifiants BASIC que le navigateur renverrait.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerServeurHttp } from './client/api/http.js';
import { adresseCourante, ouvrir, preparerNavigateur } from './testing/ecran.js';
import { demarrerPileDeTest, type PileDeTest } from './testing/pile.js';

let pile: PileDeTest;
let compte: 'agent' | 'instructeur' = 'agent';
const vraiFetch = globalThis.fetch;

beforeAll(async () => {
  pile = await demarrerPileDeTest();
});
afterAll(async () => {
  globalThis.fetch = vraiFetch;
  await pile.fermer();
});
beforeEach(() => {
  preparerNavigateur();
  compte = 'agent';
  globalThis.fetch = ((entree: RequestInfo | URL, init?: RequestInit) => {
    const entetes = new Headers(init?.headers);
    entetes.set('Authorization', pile.entetesBasic(compte));
    return vraiFetch(new URL(String(entree), pile.url), { ...init, headers: entetes });
  }) as typeof fetch;
});
afterEach(cleanup);

const api = () => creerServeurHttp();
const dossier = (numero: string) => pile.legacy.dossiers.find((d) => d.number === numero)!;

describe('écrans + client HTTP + couche serveur', () => {
  it('recherche : critères transmis, résultats affichés, saisie refusée signalée', async () => {
    const user = userEvent.setup();
    ouvrir(api(), '/recherche.do');
    await user.type(screen.getByLabelText('Demandeur'), 'lavoir');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    await screen.findByRole('link', { name: 'D-0003' });
    expect(screen.getAllByRole('link')).toHaveLength(1);

    await user.clear(screen.getByLabelText('Demandeur'));
    await user.type(screen.getByLabelText('Déposé du'), '31/02/2024');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    expect((await screen.findByRole('alert')).textContent).toBe('La date « Déposé du » doit être au format jj/mm/aaaa.');
  });

  it('fiche : enregistre, puis refuse une saisie invalide sans rien changer', async () => {
    const user = userEvent.setup();
    ouvrir(api(), '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    await user.type(screen.getByLabelText('Objet'), ' (corrigé)');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(dossier('D-0002').subject).toBe('Déclaration préalable pour une clôture (corrigé)'));
    await screen.findByDisplayValue('Déclaration préalable pour une clôture (corrigé)');

    await user.clear(screen.getByLabelText('Demandeur'));
    fireEvent.keyDown(document, { key: 's', keyCode: 83, ctrlKey: true });
    await screen.findByText('Le demandeur est obligatoire.');
    expect(dossier('D-0002').applicant).toBe("Jean-François L'Hôte");
  });

  it('fiche : un dossier remis est en lecture seule et inconnu donne 404', async () => {
    ouvrir(api(), '/fiche.do?number=D-0001');
    await screen.findByText('Remis');
    expect((screen.getByLabelText('Objet') as HTMLInputElement).readOnly).toBe(true);
    cleanup();
    ouvrir(api(), '/fiche.do?number=D-9999');
    await screen.findByRole('heading', { name: 'HTTP Status 404 – Not Found' });
  });

  it('remise : un agent est renvoyé aux instructeurs et ne remet rien', async () => {
    ouvrir(api(), '/remise.do?number=D-0003');
    await screen.findByText('Remise réservée aux instructeurs');
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
    expect(dossier('D-0003').status).toBe('EN_INSTRUCTION');
  });

  it('remise : un instructeur remet, la date vient de l’application actuelle, l’accusé est servi sans jeton', async () => {
    compte = 'instructeur';
    const user = userEvent.setup();
    ouvrir(api(), '/remise.do?number=D-0003');
    await user.click(await screen.findByRole('button', { name: 'Remettre' }));
    await screen.findByText('Dossier remis le 22/11/2025');
    expect(adresseCourante()).toBe('/remise.do?number=D-0003');
    expect(dossier('D-0003')).toMatchObject({ status: 'REMIS', submittedOn: '2025-11-22' });

    const lien = screen.getByRole('link', { name: 'Accusé de remise' }).getAttribute('href')!;
    expect(lien).not.toContain(pile.archive.url);
    const accuse = await globalThis.fetch(lien);
    expect(accuse.status).toBe(200);
    expect(await accuse.text()).toContain('Accusé de remise du dossier D-0003');
    expect(pile.archive.appels.at(-1)).toEqual({ chemin: '/accuse-de-remise', jeton: expect.any(String), numero: 'D-0003' });
  });

  it('remise : une remise refusée par le service métier affiche son message', async () => {
    compte = 'instructeur';
    const user = userEvent.setup();
    ouvrir(api(), '/remise.do?number=D-0006');
    const bouton = await screen.findByRole('button', { name: 'Remettre' });
    dossier('D-0006').status = 'REMIS';
    await user.click(bouton);
    await screen.findByRole('heading', { name: 'HTTP Status 409 – Conflict' });
    expect(screen.getByText('Dossier D-0006 cannot be submitted from status REMIS')).toBeTruthy();
  });

  it('serveur injoignable : page d’erreur 503', async () => {
    globalThis.fetch = (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch;
    ouvrir(api(), '/fiche.do?number=D-0002');
    await screen.findByRole('heading', { name: 'HTTP Status 503 – Service Unavailable' });
  });

  it('réponse inattendue du serveur : page d’erreur 502', async () => {
    globalThis.fetch = (() => Promise.resolve(new Response('{"x":1}', { status: 200 }))) as typeof fetch;
    ouvrir(api(), '/fiche.do?number=D-0002');
    await screen.findByRole('heading', { name: 'HTTP Status 502 – Bad Gateway' });
    vi.restoreAllMocks();
  });
});
