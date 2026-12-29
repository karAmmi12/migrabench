import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { App } from '../client/App.js';
import type { ServeurDossiers } from '../client/api/serveur.js';

/** Affiche l'application à une adresse donnée, comme un navigateur qui ouvre ce lien. */
export function ouvrir(api: ServeurDossiers, adresse: string) {
  window.history.replaceState(null, '', adresse);
  return render(<App api={api} />);
}

export function preparerNavigateur(): void {
  window.scrollTo = vi.fn();
}

export const adresseCourante = () => window.location.pathname + window.location.search;
