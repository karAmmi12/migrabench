// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ouvrir, preparerNavigateur } from '../testing/ecran.js';
import { creerServeurMemoire } from '../testing/serveurMemoire.js';

beforeEach(preparerNavigateur);
afterEach(cleanup);

describe('App : adresses', () => {
  it('une adresse inconnue donne la page 404', () => {
    ouvrir(creerServeurMemoire(), '/nimporte/quoi');
    expect(screen.getByRole('heading', { name: 'HTTP Status 404 – Not Found' })).toBeTruthy();
    expect(screen.getByText(/did not find a current representation/)).toBeTruthy();
  });

  it.each(['/', '/index.jsp', '/recherche.do'])('%s ouvre la recherche', (adresse) => {
    ouvrir(creerServeurMemoire(), adresse);
    expect(screen.getByRole('heading', { name: 'Recherche de dossiers' })).toBeTruthy();
  });
});
