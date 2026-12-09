import { createHash, timingSafeEqual } from "node:crypto";
import { statSync } from "node:fs";
import type { NextFunction, Request, Response } from "express";
import { readTextFile } from "./config.js";
import type { Role } from "../shared/types.js";

const REALM = "dossiers";
const ROLES: readonly string[] = ["agent", "instructeur"];

interface User {
  username: string;
  password: string;
  role: string;
}

/** Utilisateurs de USERS_FILE, relus si le fichier change. */
export class UserStore {
  private users = new Map<string, User>();
  private stamp = "";

  constructor(private readonly path: string) {
    this.reload(true);
  }

  private reload(strict: boolean): void {
    try {
      const stat = statSync(this.path);
      const stamp = `${stat.mtimeMs}:${stat.size}`;
      if (stamp === this.stamp) return;
      const parsed: unknown = JSON.parse(readTextFile(this.path));
      if (!Array.isArray(parsed)) throw new Error("le fichier doit contenir un tableau");
      const users = new Map<string, User>();
      for (const entry of parsed) {
        if (
          entry !== null &&
          typeof entry === "object" &&
          typeof (entry as User).username === "string" &&
          typeof (entry as User).password === "string" &&
          typeof (entry as User).role === "string"
        ) {
          const user = entry as User;
          users.set(user.username, user);
        }
      }
      this.users = users;
      this.stamp = stamp;
    } catch (error) {
      // Au démarrage, une erreur est fatale ; ensuite on garde la dernière liste valide.
      if (strict) {
        throw new Error(`USERS_FILE illisible (${this.path}) : ${(error as Error).message}`);
      }
    }
  }

  find(username: string): User | undefined {
    this.reload(false);
    return this.users.get(username);
  }
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function sameSecret(expected: string, given: string): boolean {
  return timingSafeEqual(digest(expected), digest(given));
}

function challenge(res: Response): void {
  res
    .status(401)
    .set("WWW-Authenticate", `Basic realm="${REALM}"`)
    .set("Cache-Control", "no-store")
    .type("text/plain; charset=utf-8")
    .send("Authentification requise.");
}

/** Identité authentifiée de la requête courante. */
export function roleOf(res: Response): Role {
  return res.locals.role as Role;
}

/**
 * Authentification HTTP BASIC avec les utilisateurs de USERS_FILE, sans écran
 * de connexion, sur toute la couche serveur (pages, ressources et API).
 */
export function basicAuth(users: UserStore) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (header === undefined) return challenge(res);
    const match = /^Basic +([A-Za-z0-9+/=_-]+) *$/i.exec(header);
    if (!match) return challenge(res);
    const decoded = Buffer.from(match[1] as string, "base64").toString("utf8");
    const separator = decoded.indexOf(":");
    if (separator < 0) return challenge(res);
    const username = decoded.slice(0, separator);
    const password = decoded.slice(separator + 1);

    const user = users.find(username);
    // Même travail que l'utilisateur existe ou non.
    const ok = sameSecret(user?.password ?? "\u0000", password) && user !== undefined;
    if (!ok || user === undefined) return challenge(res);
    if (!ROLES.includes(user.role)) {
      res.status(403).type("text/plain; charset=utf-8").send("Accès refusé.");
      return;
    }
    res.locals.role = user.role as Role;
    res.locals.username = user.username;
    next();
  };
}
