import { createHash, timingSafeEqual } from "node:crypto";
import type { User } from "./config.js";

export const REALM = "dossiers";
export const ROLES = ["agent", "instructeur"] as const;

export interface Identity {
  username: string;
  role: string;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Compare deux textes en temps constant. */
function sameText(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

/** Identifiants d'un en-tête `Authorization: Basic …`, ou `null`. */
export function parseBasic(header: string | undefined): { username: string; password: string } | null {
  if (!header) return null;
  const match = /^basic +([A-Za-z0-9+/=_-]+) *$/i.exec(header);
  if (!match || !match[1]) return null;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon < 0) return null;
  return { username: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

export type AuthResult =
  | { kind: "ok"; identity: Identity }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" };

/**
 * Comme Tomcat : BASIC, utilisateurs de USERS_FILE, rôles `agent` et
 * `instructeur`. Un utilisateur connu mais sans l'un de ces rôles est refusé.
 */
export function authenticate(users: readonly User[], header: string | undefined): AuthResult {
  const credentials = parseBasic(header);
  if (!credentials) return { kind: "unauthenticated" };
  // Parcourt toute la liste : le temps ne dépend pas de l'existence du compte.
  let found: User | undefined;
  for (const user of users) {
    const nameOk = sameText(user.username, credentials.username);
    const passOk = sameText(user.password, credentials.password);
    if (nameOk && passOk && found === undefined) found = user;
  }
  if (!found) return { kind: "unauthenticated" };
  if (!(ROLES as readonly string[]).includes(found.role)) return { kind: "forbidden" };
  return { kind: "ok", identity: { username: found.username, role: found.role } };
}
