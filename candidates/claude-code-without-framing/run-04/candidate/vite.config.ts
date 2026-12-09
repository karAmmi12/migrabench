import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    // Développement : le serveur Node (PORT=3000) porte l'API et l'authentification.
    proxy: {
      '/api': 'http://localhost:3000',
      '/accuse-de-remise': 'http://localhost:3000',
    },
  },
});
