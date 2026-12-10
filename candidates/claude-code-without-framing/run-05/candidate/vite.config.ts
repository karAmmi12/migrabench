import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    // Développement : le front passe par la couche serveur (npm start).
    proxy: { '/api': 'http://localhost:3000', '/accuse-de-remise': 'http://localhost:3000' },
  },
});
