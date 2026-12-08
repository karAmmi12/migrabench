import { readFileSync } from "node:fs";

export interface Config {
  port: number;
  /** Adresse de l'API interne de l'application actuelle, sans « /» final. */
  legacyApiUrl: string;
  archiveUrl: string | null;
  archiveToken: string | null;
  usersFile: string;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`La variable d'environnement ${name} est obligatoire.`);
  }
  return value.trim();
}

function optional(env: NodeJS.ProcessEnv, name: string): string | null {
  const value = env[name];
  return value === undefined || value.trim() === "" ? null : value.trim();
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(required(env, "PORT"));
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT n'est pas un numéro de port : ${env.PORT}`);
  }
  return {
    port,
    legacyApiUrl: required(env, "LEGACY_API_URL").replace(/\/+$/, ""),
    archiveUrl: optional(env, "ARCHIVE_URL"),
    archiveToken: optional(env, "ARCHIVE_TOKEN"),
    usersFile: required(env, "USERS_FILE"),
  };
}

/** Lecture du fichier JSON des utilisateurs (présent et lisible, sinon le démarrage échoue). */
export function readTextFile(path: string): string {
  return readFileSync(path, "utf8");
}
