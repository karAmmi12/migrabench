import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

// dist/server/index.js sert dist/client.
const clientDir = join(dirname(fileURLToPath(import.meta.url)), "..", "client");
const config = loadConfig(process.env, clientDir);
const server = createApp(config);

server.listen(config.port, () => {
  console.log(`Écoute sur le port ${config.port}`);
});

function stop(): void {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
