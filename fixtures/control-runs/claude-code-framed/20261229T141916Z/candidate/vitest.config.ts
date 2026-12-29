import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    // Les tests du front demandent jsdom par un commentaire en tête de
    // fichier (« @vitest-environment jsdom ») ; les autres tournent sous Node.
    environment: 'node',
    restoreMocks: true,
  },
});
