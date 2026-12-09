import { readFileSync } from "node:fs";

export interface User {
  username: string;
  password: string;
  role: string;
}

export interface Config {
  port: number;
  legacyApiUrl: string;
  archiveUrl: string;
  archiveToken: string;
  users: User[];
  /** Dossier des fichiers du front construit. */
  clientDir: string;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value === "") {
    throw new Error(`La variable d'environnement ${name} est obligatoire.`);
  }
  return value;
}

export function parseUsers(json: string): User[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data)) throw new Error("USERS_FILE doit contenir un tableau JSON.");
  return data.map((entry: unknown, index) => {
    const user = entry as Partial<User> | null;
    if (
      !user ||
      typeof user.username !== "string" ||
      typeof user.password !== "string" ||
      typeof user.role !== "string"
    ) {
      throw new Error(`USERS_FILE : l'entrée ${index} n'a pas username, password et role.`);
    }
    return { username: user.username, password: user.password, role: user.role };
  });
}

export function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

export function loadConfig(env: NodeJS.ProcessEnv, clientDir: string): Config {
  const portText = env.PORT ?? "8080";
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT n'est pas un port valide : ${portText}`);
  }
  return {
    port,
    legacyApiUrl: stripTrailingSlashes(required(env, "LEGACY_API_URL")),
    archiveUrl: stripTrailingSlashes(required(env, "ARCHIVE_URL")),
    archiveToken: required(env, "ARCHIVE_TOKEN"),
    users: parseUsers(readFileSync(required(env, "USERS_FILE"), "utf8")),
    clientDir,
  };
}
