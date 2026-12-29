import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Le front est construit dans dist/client ; la couche serveur (dist/server)
// le sert. Rien ici ne dépend du réseau ni de variables d'environnement.
export default defineConfig({
  root: 'src/client',
  plugins: [react()],
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
    sourcemap: false,
  },
});
