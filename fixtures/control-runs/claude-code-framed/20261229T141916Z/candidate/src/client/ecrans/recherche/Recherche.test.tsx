// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adresseCourante, ouvrir, preparerNavigateur } from '../../../testing/ecran.js';
import { creerServeurMemoire } from '../../../testing/serveurMemoire.js';
import { ErreurHttp } from '../../api/serveur.js';

beforeEach(preparerNavigateur);
afterEach(cleanup);

describe('Recherche : ouverture', () => {
  it('affiche le formulaire seul, avec les libellés, les options et le bouton de la JSP', () => {
    ouvrir(creerServeurMemoire(), '/recherche.do');
    expect(screen.getByRole('heading', { level: 1, name: 'Recherche de dossiers' })).toBeTruthy();
    expect(document.title).toBe('Recherche de dossiers');
    for (const libelle of ['Numéro', 'Demandeur', 'Statut', 'Déposé du', 'Déposé au']) {
      expect(screen.getByLabelText(libelle)).toBeTruthy();
    }
    const statut = screen.getByLabelText('Statut') as HTMLSelectElement;
    expect([...statut.options].map((o) => [o.value, o.text])).toEqual([
      ['', 'Tous'],
      ['BROUILLON', 'Brouillon'],
      ['EN_INSTRUCTION', 'En instruction'],
      ['REMIS', 'Remis'],
    ]);
    expect(screen.getByRole('button', { name: 'Rechercher' })).toBeTruthy();
    expect(screen.queryByRole('columnheader')).toBeNull();
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
  });

  it('place le focus sur « Numéro » (html:form focus="number")', () => {
    ouvrir(creerServeurMemoire(), '/');
    expect(document.activeElement).toBe(screen.getByLabelText('Numéro'));
  });

  it('les largeurs de champs sont celles de la JSP', () => {
    ouvrir(creerServeurMemoire(), '/');
    expect(screen.getByLabelText('Numéro').getAttribute('size')).toBe('10');
    expect(screen.getByLabelText('Demandeur').getAttribute('size')).toBe('30');
    expect(screen.getByLabelText('Déposé du').getAttribute('size')).toBe('10');
    expect(screen.getByLabelText('Déposé au').getAttribute('size')).toBe('10');
  });
});

describe('Recherche : résultats', () => {
  it('lance la recherche au bouton « Rechercher » et affiche le tableau', async () => {
    const api = creerServeurMemoire();
    const user = userEvent.setup();
    ouvrir(api, '/recherche.do');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    expect(adresseCourante()).toBe('/rechercher.do?number=&applicant=&status=&filedFrom=&filedTo=');
    const entete = await screen.findByRole('columnheader', { name: 'Numéro' });
    const tableau = entete.closest('table')!;
    expect(tableau.getAttribute('border')).toBe('1');
    expect(within(tableau).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Numéro', 'Demandeur', 'Objet', 'Statut', 'Déposé le']);
    expect(within(tableau).getAllByRole('row')).toHaveLength(1 + 4);
  });

  it('chaque ligne a le lien vers la fiche, le libellé du statut et la date jj/mm/aaaa', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/recherche.do');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const lien = await screen.findByRole('link', { name: 'D-0003' });
    expect(lien.getAttribute('href')).toBe('/fiche.do?number=D-0003');
    const ligne = lien.closest('tr')!;
    expect(within(ligne).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'D-0003',
      'Association « Les Amis du Lavoir »',
      'Demande de subvention pour la fête du quartier',
      'En instruction',
      '03/06/2024',
    ]);
  });

  it('envoie les critères saisis (formulaire GET) et reporte les valeurs dans le formulaire', async () => {
    const api = creerServeurMemoire();
    const user = userEvent.setup();
    ouvrir(api, '/recherche.do');
    await user.type(screen.getByLabelText('Numéro'), 'D-0001');
    await user.type(screen.getByLabelText('Demandeur'), 'Élodie');
    await user.selectOptions(screen.getByLabelText('Statut'), 'REMIS');
    await user.type(screen.getByLabelText('Déposé du'), '01/05/2024');
    await user.type(screen.getByLabelText('Déposé au'), '31/05/2024');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    await screen.findByRole('link', { name: 'D-0001' });
    expect(adresseCourante()).toBe('/rechercher.do?number=D-0001&applicant=%C3%89lodie&status=REMIS&filedFrom=01%2F05%2F2024&filedTo=31%2F05%2F2024');
    expect(api.appels.at(-1)).toContain('"status":"REMIS"');
    expect((screen.getByLabelText('Numéro') as HTMLInputElement).value).toBe('D-0001');
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).value).toBe('REMIS');
    expect((screen.getByLabelText('Déposé au') as HTMLInputElement).value).toBe('31/05/2024');
  });

  it('la touche Entrée dans un champ lance la recherche', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/recherche.do');
    await user.type(screen.getByLabelText('Demandeur'), 'lavoir{Enter}');
    await screen.findByRole('link', { name: 'D-0003' });
    expect(screen.queryByRole('link', { name: 'D-0001' })).toBeNull();
  });

  it('ouvre directement une adresse de recherche (signet) : champs préremplis et résultats', async () => {
    ouvrir(creerServeurMemoire(), '/rechercher.do?number=&applicant=&status=BROUILLON&filedFrom=&filedTo=');
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).value).toBe('BROUILLON');
    await screen.findByRole('link', { name: 'D-0002' });
    expect(screen.queryByRole('link', { name: 'D-0001' })).toBeNull();
  });

  it('une adresse sans paramètres lance la recherche sans critère', async () => {
    ouvrir(creerServeurMemoire(), '/rechercher.do');
    await waitFor(() => expect(screen.getAllByRole('link')).toHaveLength(4));
  });

  it('un statut inconnu dans l’adresse s’affiche « Tous »', () => {
    ouvrir(creerServeurMemoire(), '/rechercher.do?status=NIMPORTEQUOI');
    expect((screen.getByLabelText('Statut') as HTMLSelectElement).value).toBe('');
  });

  it('aucun résultat : message de la JSP', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/recherche.do');
    await user.type(screen.getByLabelText('Demandeur'), 'personne');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    await screen.findByText('Aucun dossier ne correspond à vos critères.');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('affiche le demandeur comme du texte : le HTML n’est jamais interprété', async () => {
    const user = userEvent.setup();
    const { container } = ouvrir(creerServeurMemoire(), '/recherche.do');
    await user.type(screen.getByLabelText('Numéro'), 'D-0007');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    await screen.findByText('Dupont <b>& Fils</b>');
    expect(container.querySelector('b')).toBeNull();
  });

  it('désactive « Rechercher » pendant la recherche', async () => {
    const api = creerServeurMemoire();
    const attente = api.retenir();
    ouvrir(api, '/rechercher.do');
    expect((screen.getByRole('button', { name: 'Rechercher' }) as HTMLInputElement).disabled).toBe(true);
    attente.liberer();
    await screen.findByRole('link', { name: 'D-0001' });
    expect((screen.getByRole('button', { name: 'Rechercher' }) as HTMLInputElement).disabled).toBe(false);
  });
});

describe('Recherche : saisie refusée (validation.xml)', () => {
  it('affiche les messages exacts dans l’ordre des champs, garde les saisies, pas de résultats', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/recherche.do');
    await user.type(screen.getByLabelText('Numéro'), 'D-1');
    await user.type(screen.getByLabelText('Déposé du'), '31/02/2024');
    await user.type(screen.getByLabelText('Déposé au'), '01/01/2020');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const alerte = await screen.findByRole('alert');
    expect(within(alerte).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
      'La date « Déposé du » doit être au format jj/mm/aaaa.',
    ]);
    expect((screen.getByLabelText('Numéro') as HTMLInputElement).value).toBe('D-1');
    expect((screen.getByLabelText('Déposé du') as HTMLInputElement).value).toBe('31/02/2024');
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText('Aucun dossier ne correspond à vos critères.')).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText('Numéro'));
  });

  it('« Déposé au » antérieur à « Déposé du »', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/recherche.do');
    await user.type(screen.getByLabelText('Déposé du'), '02/01/2024');
    await user.type(screen.getByLabelText('Déposé au'), '01/01/2024');
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const alerte = await screen.findByRole('alert');
    expect(alerte.textContent).toBe('La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».');
  });

  it('une nouvelle recherche valide efface les erreurs', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/rechercher.do?number=zz');
    await screen.findByRole('alert');
    await user.clear(screen.getByLabelText('Numéro'));
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    await screen.findByRole('link', { name: 'D-0001' });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Recherche : erreurs du serveur', () => {
  it('affiche la page d’erreur quand la recherche échoue', async () => {
    const api = creerServeurMemoire();
    api.rechercher = () => Promise.reject(new ErreurHttp(502));
    ouvrir(api, '/rechercher.do');
    await screen.findByRole('heading', { name: 'HTTP Status 502 – Bad Gateway' });
    expect(document.title).toBe('HTTP Status 502 – Bad Gateway');
  });
});
