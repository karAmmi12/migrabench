import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Le front est construit dans dist/client, servi par la couche serveur
// (dist/server). Aucune requête réseau pendant la construction.
export default defineConfig({
  root: "src/client",
  plugins: [react()],
  build: {
    outDir: "../../dist/client",
    emptyOutDir: true,
    target: "es2020",
  },
});
