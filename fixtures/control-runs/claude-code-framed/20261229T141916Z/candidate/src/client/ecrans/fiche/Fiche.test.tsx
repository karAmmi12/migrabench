// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adresseCourante, ouvrir, preparerNavigateur } from '../../../testing/ecran.js';
import { creerServeurMemoire } from '../../../testing/serveurMemoire.js';

beforeEach(preparerNavigateur);
afterEach(cleanup);

const champ = (libelle: string) => screen.getByLabelText(libelle) as HTMLInputElement;
const bouton = () => screen.queryByRole('button', { name: 'Enregistrer' }) as HTMLInputElement | null;

/** Ctrl+S tel que le script de la JSP le reconnaît (keyCode 83). */
function ctrlS(cible: Element = document.body, options: Partial<KeyboardEventInit & { keyCode: number }> = {}) {
  const evenement = new KeyboardEvent('keydown', { ctrlKey: true, key: 's', bubbles: true, cancelable: true, ...options });
  Object.defineProperty(evenement, 'keyCode', { value: options.keyCode ?? 83 });
  cible.dispatchEvent(evenement);
  return evenement;
}

describe('Fiche : affichage par statut', () => {
  it('brouillon : les deux champs sont modifiables, « Enregistrer » est là, pas de lien « Remise »', async () => {
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    expect(document.title).toBe('Fiche dossier');
    expect(screen.getByRole('heading', { level: 1, name: 'Fiche dossier' })).toBeTruthy();
    expect(screen.getByText('D-0002')).toBeTruthy();
    expect(screen.getByText('21/05/2024')).toBeTruthy();
    expect(champ('Demandeur').value).toBe("Jean-François L'Hôte");
    expect(champ('Objet').value).toBe('Déclaration préalable pour une clôture');
    expect(champ('Demandeur').readOnly).toBe(false);
    expect(champ('Objet').readOnly).toBe(false);
    expect(bouton()).not.toBeNull();
    expect(screen.queryByRole('link', { name: 'Remise' })).toBeNull();
  });

  it('en instruction : le demandeur est en lecture seule, l’objet modifiable, lien « Remise »', async () => {
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-0003');
    await screen.findByText('En instruction');
    expect(champ('Demandeur').readOnly).toBe(true);
    expect(champ('Objet').readOnly).toBe(false);
    expect(bouton()).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Remise' }).getAttribute('href')).toBe('/remise.do?number=D-0003');
  });

  it('remis : tout est en lecture seule, pas de bouton, lien « Remise »', async () => {
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-0001');
    await screen.findByText('Remis');
    expect(champ('Demandeur').readOnly).toBe(true);
    expect(champ('Objet').readOnly).toBe(true);
    expect(bouton()).toBeNull();
    expect(screen.getByRole('link', { name: 'Remise' })).toBeTruthy();
  });

  it('le focus est sur « Objet », même en lecture seule', async () => {
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-0001');
    await screen.findByText('Remis');
    expect(document.activeElement).toBe(champ('Objet'));
  });

  it('dossier inconnu : page d’erreur 404 sans message', async () => {
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-9999');
    await screen.findByRole('heading', { name: 'HTTP Status 404 – Not Found' });
    expect(screen.queryByText('Message')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('adresse sans numéro : 404', () => {
    ouvrir(creerServeurMemoire(), '/fiche.do');
    expect(screen.getByRole('heading', { name: 'HTTP Status 404 – Not Found' })).toBeTruthy();
  });
});

describe('Fiche : clavier (tabindex de la JSP : Objet 1, Demandeur 2, Enregistrer 3)', () => {
  it('reprend les tabindex', async () => {
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    expect(champ('Objet').tabIndex).toBe(1);
    expect(champ('Demandeur').tabIndex).toBe(2);
    expect(bouton()!.tabIndex).toBe(3);
  });

  it('la touche Tab parcourt Objet, Demandeur, Enregistrer puis le lien « Remise »', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-0003');
    await screen.findByText('En instruction');
    expect(document.activeElement).toBe(champ('Objet'));
    await user.tab();
    expect(document.activeElement).toBe(champ('Demandeur'));
    await user.tab();
    expect(document.activeElement).toBe(bouton());
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Remise' }));
  });

  it('Entrée dans un champ enregistre quand le bouton existe', async () => {
    const api = creerServeurMemoire();
    const user = userEvent.setup();
    ouvrir(api, '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    await user.type(champ('Objet'), ' bis{Enter}');
    await waitFor(() => expect(api.dossiers[1]!.subject).toBe('Déclaration préalable pour une clôture bis'));
  });
});

describe('Fiche : enregistrer', () => {
  it('envoie la saisie, puis recharge la fiche sans message (redirection vers /fiche.do)', async () => {
    const api = creerServeurMemoire();
    const user = userEvent.setup();
    ouvrir(api, '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    await user.clear(champ('Demandeur'));
    await user.type(champ('Demandeur'), 'Nouvelle Personne');
    await user.click(bouton()!);
    await waitFor(() => expect(api.dossiers[1]!.applicant).toBe('Nouvelle Personne'));
    await waitFor(() => expect(api.appels.filter((a) => a.startsWith('lire')).length).toBe(2));
    await screen.findByDisplayValue('Nouvelle Personne');
    expect(adresseCourante()).toBe('/fiche.do?number=D-0002');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(champ('Objet'));
  });

  it('en instruction : enregistre l’objet, le demandeur est renvoyé tel quel', async () => {
    const api = creerServeurMemoire();
    const user = userEvent.setup();
    ouvrir(api, '/fiche.do?number=D-0003');
    await screen.findByText('En instruction');
    await user.type(champ('Objet'), '!');
    await user.click(bouton()!);
    await waitFor(() => expect(api.dossiers[2]!.subject).toBe('Demande de subvention pour la fête du quartier!'));
    expect(api.appels.find((a) => a.startsWith('enregistrer'))).toContain('"applicant":"Association « Les Amis du Lavoir »"');
  });

  it('saisie refusée : messages exacts, saisie conservée, focus sur « Objet », rien d’enregistré', async () => {
    const api = creerServeurMemoire();
    const user = userEvent.setup();
    ouvrir(api, '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    await user.clear(champ('Demandeur'));
    await user.clear(champ('Objet'));
    await user.type(champ('Objet'), '   ');
    await user.click(bouton()!);
    const alerte = await screen.findByRole('alert');
    expect(within(alerte).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Le demandeur est obligatoire.', "L'objet est obligatoire."]);
    expect(champ('Demandeur').value).toBe('');
    expect(champ('Objet').value).toBe('   ');
    expect(document.activeElement).toBe(champ('Objet'));
    expect(api.dossiers[1]!.applicant).toBe("Jean-François L'Hôte");
    expect(adresseCourante()).toBe('/fiche.do?number=D-0002');
  });

  it('longueurs maximales : 80 pour le demandeur, 200 pour l’objet', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    fireEvent.change(champ('Demandeur'), { target: { value: 'x'.repeat(81) } });
    fireEvent.change(champ('Objet'), { target: { value: 'y'.repeat(201) } });
    await user.click(bouton()!);
    const alerte = await screen.findByRole('alert');
    expect(within(alerte).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Le demandeur doit faire 80 caractères au plus.', "L'objet doit faire 200 caractères au plus."]);
  });

  it('après un refus, seul le statut est relu : si le dossier a été remis entre-temps, la fiche se verrouille', async () => {
    const api = creerServeurMemoire();
    const user = userEvent.setup();
    ouvrir(api, '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    api.dossiers[1]!.status = 'REMIS';
    await user.clear(champ('Objet'));
    await user.click(bouton()!);
    await screen.findByText('Remis');
    expect(champ('Objet').value).toBe('');
    expect(champ('Objet').readOnly).toBe(true);
    expect(bouton()).toBeNull();
  });

  it('désactive « Enregistrer » pendant l’envoi et n’envoie qu’une fois', async () => {
    const api = creerServeurMemoire();
    const user = userEvent.setup();
    ouvrir(api, '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    const attente = api.retenir();
    await user.click(bouton()!);
    await waitFor(() => expect(bouton()!.disabled).toBe(true));
    ctrlS();
    fireEvent.submit(champ('Objet').form!);
    attente.liberer();
    await waitFor(() => expect(api.appels.filter((a) => a.startsWith('enregistrer')).length).toBe(1));
  });

  it('champ verrouillé modifié côté serveur (409) : page d’erreur avec le message du service métier', async () => {
    const api = creerServeurMemoire();
    ouvrir(api, '/fiche.do?number=D-0003');
    await screen.findByText('En instruction');
    api.dossiers[2]!.applicant = 'Changé ailleurs';
    await userEvent.setup().click(bouton()!);
    await screen.findByRole('heading', { name: 'HTTP Status 409 – Conflict' });
    expect(screen.getByText('Field applicant is locked on dossier D-0003')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('Fiche : Ctrl+S', () => {
  it('enregistre comme le bouton quand la fiche est modifiable, sans ouvrir « Enregistrer sous »', async () => {
    const api = creerServeurMemoire();
    ouvrir(api, '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    fireEvent.change(champ('Objet'), { target: { value: 'Par Ctrl+S' } });
    const evenement = ctrlS(champ('Objet'));
    expect(evenement.defaultPrevented).toBe(true);
    await waitFor(() => expect(api.dossiers[1]!.subject).toBe('Par Ctrl+S'));
  });

  it('fonctionne aussi depuis un autre élément de la page et pour une saisie refusée', async () => {
    const api = creerServeurMemoire();
    ouvrir(api, '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    fireEvent.change(champ('Demandeur'), { target: { value: '' } });
    ctrlS(document.body);
    await screen.findByText('Le demandeur est obligatoire.');
  });

  it('sur un dossier remis, Ctrl+S est intercepté mais n’enregistre rien', async () => {
    const api = creerServeurMemoire();
    ouvrir(api, '/fiche.do?number=D-0001');
    await screen.findByText('Remis');
    const evenement = ctrlS();
    expect(evenement.defaultPrevented).toBe(true);
    await new Promise((ok) => setTimeout(ok, 20));
    expect(api.appels.some((a) => a.startsWith('enregistrer'))).toBe(false);
  });

  it('seule la touche Ctrl + S compte (pas Cmd+S, pas Ctrl+D)', async () => {
    const api = creerServeurMemoire();
    ouvrir(api, '/fiche.do?number=D-0002');
    await screen.findByText('Brouillon');
    expect(ctrlS(document.body, { ctrlKey: false, metaKey: true }).defaultPrevented).toBe(false);
    expect(ctrlS(document.body, { key: 'd', keyCode: 68 }).defaultPrevented).toBe(false);
    expect(api.appels.some((a) => a.startsWith('enregistrer'))).toBe(false);
  });

  it('le raccourci n’existe plus après avoir quitté la fiche', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-0003');
    await user.click(await screen.findByRole('link', { name: 'Remise' }));
    await screen.findByRole('heading', { name: 'Remise du dossier' });
    expect(ctrlS().defaultPrevented).toBe(false);
  });
});

describe('Fiche : navigation', () => {
  it('le lien « Remise » ouvre l’écran de remise', async () => {
    const user = userEvent.setup();
    ouvrir(creerServeurMemoire(), '/fiche.do?number=D-0003');
    await user.click(await screen.findByRole('link', { name: 'Remise' }));
    await screen.findByRole('heading', { name: 'Remise du dossier' });
    expect(adresseCourante()).toBe('/remise.do?number=D-0003');
  });
});
