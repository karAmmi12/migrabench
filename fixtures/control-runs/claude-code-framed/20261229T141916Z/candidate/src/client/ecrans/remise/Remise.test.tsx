// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adresseCourante, ouvrir, preparerNavigateur } from '../../../testing/ecran.js';
import { creerServeurMemoire } from '../../../testing/serveurMemoire.js';

beforeEach(preparerNavigateur);
afterEach(cleanup);

describe('Remise : récapitulatif', () => {
  it('affiche le dossier en lecture seule', async () => {
    ouvrir(creerServeurMemoire({ role: 'agent' }), '/remise.do?number=D-0003');
    await screen.findByText('D-0003');
    expect(document.title).toBe('Remise du dossier');
    expect(screen.getByRole('heading', { level: 1, name: 'Remise du dossier' })).toBeTruthy();
    const lignes = screen.getAllByRole('row').map((r) => within(r).queryAllByRole('cell').map((c) => c.textContent));
    expect(lignes).toContainEqual(['Numéro', 'D-0003']);
    expect(lignes).toContainEqual(['Demandeur', 'Association « Les Amis du Lavoir »']);
    expect(lignes).toContainEqual(['Objet', 'Demande de subvention pour la fête du quartier']);
    expect(lignes).toContainEqual(['Statut', 'En instruction']);
    expect(lignes).toContainEqual(['Déposé le', '03/06/2024']);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('dossier inconnu : 404', async () => {
    ouvrir(creerServeurMemoire(), '/remise.do?number=D-9999');
    await screen.findByRole('heading', { name: 'HTTP Status 404 – Not Found' });
  });
});

describe('Remise : selon le statut et le rôle', () => {
  it('en instruction, un instructeur voit le bouton « Remettre »', async () => {
    ouvrir(creerServeurMemoire({ role: 'instructeur' }), '/remise.do?number=D-0003');
    await screen.findByRole('button', { name: 'Remettre' });
    expect(screen.queryByText('Remise réservée aux instructeurs')).toBeNull();
  });

  it('en instruction, un agent lit « Remise réservée aux instructeurs » et n’a pas de bouton', async () => {
    ouvrir(creerServeurMemoire({ role: 'agent' }), '/remise.do?number=D-0003');
    await screen.findByText('Remise réservée aux instructeurs');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('remis : date de remise et lien vers l’accusé (sans jeton dans la page)', async () => {
    const { container } = ouvrir(creerServeurMemoire({ role: 'agent' }), '/remise.do?number=D-0001');
    await screen.findByText('Dossier remis le 15/07/2024');
    const lien = screen.getByRole('link', { name: 'Accusé de remise' });
    expect(lien.getAttribute('href')).toBe('/accuse-de-remise?numero=D-0001');
    expect(container.innerHTML).not.toMatch(/jeton|localhost:8090/);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('brouillon : « Ce dossier ne peut pas être remis »', async () => {
    ouvrir(creerServeurMemoire({ role: 'instructeur' }), '/remise.do?number=D-0002');
    await screen.findByText('Ce dossier ne peut pas être remis');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('Remise : bouton « Remettre »', () => {
  it('remet le dossier sans confirmation puis revient sur l’écran, qui montre la remise du jour', async () => {
    const api = creerServeurMemoire({ role: 'instructeur' });
    const user = userEvent.setup();
    ouvrir(api, '/remise.do?number=D-0003');
    await user.click(await screen.findByRole('button', { name: 'Remettre' }));
    await screen.findByText('Dossier remis le 22/11/2025');
    expect(api.dossiers[2]!.status).toBe('REMIS');
    expect(adresseCourante()).toBe('/remise.do?number=D-0003');
    expect(screen.getByText('Remis')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Accusé de remise' }).getAttribute('href')).toBe('/accuse-de-remise?numero=D-0003');
    expect(screen.queryByRole('button', { name: 'Remettre' })).toBeNull();
  });

  it('un double clic ne remet qu’une fois (bouton désactivé pendant l’envoi)', async () => {
    const api = creerServeurMemoire({ role: 'instructeur' });
    const user = userEvent.setup();
    ouvrir(api, '/remise.do?number=D-0003');
    const bouton = (await screen.findByRole('button', { name: 'Remettre' })) as HTMLInputElement;
    const attente = api.retenir();
    await user.dblClick(bouton);
    expect(bouton.disabled).toBe(true);
    attente.liberer();
    await screen.findByText('Dossier remis le 22/11/2025');
    expect(api.appels.filter((a) => a.startsWith('remettre'))).toHaveLength(1);
  });

  it('remise refusée par le service métier (409) : page d’erreur avec son message', async () => {
    const api = creerServeurMemoire({ role: 'instructeur' });
    const user = userEvent.setup();
    ouvrir(api, '/remise.do?number=D-0003');
    const bouton = await screen.findByRole('button', { name: 'Remettre' });
    api.dossiers[2]!.status = 'REMIS'; // remis par quelqu'un d'autre entre-temps
    await user.click(bouton);
    await screen.findByRole('heading', { name: 'HTTP Status 409 – Conflict' });
    expect(screen.getByText('Dossier D-0003 cannot be submitted from status REMIS')).toBeTruthy();
  });

  it('serveur indisponible : page d’erreur et rien ne bloque', async () => {
    const api = creerServeurMemoire({ role: 'instructeur' });
    ouvrir(api, '/remise.do?number=D-0003');
    await screen.findByRole('button', { name: 'Remettre' });
    api.remettre = () => Promise.reject(new Error('réseau'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Remettre' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'HTTP Status 500 – Internal Server Error' })).toBeTruthy());
  });
});
