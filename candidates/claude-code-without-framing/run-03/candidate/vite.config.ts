import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Le front est construit dans dist/client ; la couche serveur (dist/server)
// le sert. Rien n'est écrit dans le dossier livré au démarrage.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    sourcemap: false,
  },
});
