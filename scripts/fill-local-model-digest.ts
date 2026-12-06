// Écrit dans une configuration d'accès local l'empreinte du modèle que sert
// Ollama (`/api/tags`), qui dépend du format téléchargé par la machine.
// Usage : node scripts/fill-local-model-digest.ts <configuration.json>
import { readFileSync, writeFileSync } from "node:fs";
import { DEFAULT_OLLAMA_URL, OLLAMA_URL_VARIABLE } from "../runner/agent-run/model-server.ts";

const path = process.argv[2] as string;
const file = JSON.parse(readFileSync(path, "utf8"));
const response = await fetch(new URL("/api/tags", process.env[OLLAMA_URL_VARIABLE] || DEFAULT_OLLAMA_URL));
const { models } = (await response.json()) as { models: { name: string; digest: string }[] };
const found = models.find(({ name }) => name === file.model);
if (found === undefined) throw new Error(`Model ${file.model} is not on the model server: ollama pull ${file.model}`);
file.localModel.digest = `sha256:${found.digest}`;
writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`);
console.log(`${path}: ${file.model} ${file.localModel.digest}`);
