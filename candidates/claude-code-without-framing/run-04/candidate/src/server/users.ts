import { readFileSync, statSync } from 'node:fs';

export const ROLES = ['agent', 'instructeur'] as const;
export type Role = (typeof ROLES)[number];

export interface User {
  username: string;
  password: string;
  role: string;
}

/**
 * Utilisateurs de USERS_FILE. Le fichier est relu quand il change (comme le
 * ferait la base d'utilisateurs de Tomcat) ; s'il devient illisible, la
 * dernière version valide reste en service.
 */
export class UserDirectory {
  private users: User[] = [];
  private stamp = '';

  constructor(private readonly path: string) {
    this.refresh(true);
  }

  all(): User[] {
    this.refresh(false);
    return this.users;
  }

  private refresh(strict: boolean): void {
    try {
      const st = statSync(this.path);
      const stamp = `${st.mtimeMs}:${st.size}`;
      if (stamp === this.stamp) return;
      const parsed: unknown = JSON.parse(readFileSync(this.path, 'utf8'));
      if (!Array.isArray(parsed)) throw new Error('le fichier doit contenir un tableau');
      this.users = parsed.flatMap((entry: unknown) => {
        const e = entry as Partial<Record<keyof User, unknown>> | null;
        if (
          e &&
          typeof e.username === 'string' &&
          typeof e.password === 'string' &&
          typeof e.role === 'string'
        ) {
          return [{ username: e.username, password: e.password, role: e.role }];
        }
        return [];
      });
      this.stamp = stamp;
    } catch (error) {
      if (strict) throw new Error(`USERS_FILE illisible (${this.path}) : ${String(error)}`);
    }
  }
}
