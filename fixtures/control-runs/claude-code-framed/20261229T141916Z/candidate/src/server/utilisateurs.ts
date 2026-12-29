/**
 * Identification : authentification HTTP BASIC avec les utilisateurs de
 * USERS_FILE (tableau JSON { username, password, role }), comme l'application
 * actuelle (Tomcat BASIC, realm « dossiers », rôles agent et instructeur).
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { ROLES, type Role } from '../shared/contrat.js';

export interface Utilisateur {
  username: string;
  role: string;
}

interface Compte {
  username: string;
  empreinteMotDePasse: Buffer;
  role: string;
}

const empreinte = (texte: string): Buffer => createHash('sha256').update(texte, 'utf8').digest();
const EMPREINTE_VIDE = empreinte('');

export function analyserFichierUtilisateurs(contenu: string): Compte[] {
  const donnees: unknown = JSON.parse(contenu);
  if (!Array.isArray(donnees)) throw new Error('USERS_FILE doit contenir un tableau JSON.');
  const comptes: Compte[] = [];
  for (const entree of donnees as unknown[]) {
    if (typeof entree !== 'object' || entree === null) continue;
    const { username, password, role } = entree as Record<string, unknown>;
    if (typeof username !== 'string' || typeof password !== 'string' || typeof role !== 'string') continue;
    if (username === '') continue;
    comptes.push({ username, empreinteMotDePasse: empreinte(password), role });
  }
  return comptes;
}

export class Annuaire {
  private comptes: Compte[];
  private modifieLe: number;

  constructor(private readonly chemin: string) {
    this.comptes = analyserFichierUtilisateurs(readFileSync(chemin, 'utf8'));
    this.modifieLe = statSync(chemin).mtimeMs;
  }

  /** Relit le fichier s'il a changé ; en cas d'erreur de lecture, garde la dernière version valide. */
  private actualiser(): void {
    try {
      const mtime = statSync(this.chemin).mtimeMs;
      if (mtime === this.modifieLe) return;
      this.comptes = analyserFichierUtilisateurs(readFileSync(this.chemin, 'utf8'));
      this.modifieLe = mtime;
    } catch {
      /* on garde les comptes déjà chargés */
    }
  }

  verifier(username: string, motDePasse: string): Utilisateur | null {
    this.actualiser();
    const compte = this.comptes.find((c) => c.username === username);
    const attendu = compte?.empreinteMotDePasse ?? EMPREINTE_VIDE;
    const egal = timingSafeEqual(attendu, empreinte(motDePasse));
    return compte && egal ? { username: compte.username, role: compte.role } : null;
  }
}

export interface Identifiants {
  username: string;
  motDePasse: string;
}

/** En-tête « Authorization: Basic … » ; le mot de passe peut contenir « : ». */
export function lireBasic(entete: string | undefined): Identifiants | null {
  if (!entete) return null;
  const m = /^Basic +([A-Za-z0-9+/=_-]+)$/i.exec(entete.trim());
  if (!m) return null;
  const decode = Buffer.from(m[1]!, 'base64').toString('utf8');
  const i = decode.indexOf(':');
  if (i < 0) return null;
  return { username: decode.slice(0, i), motDePasse: decode.slice(i + 1) };
}

export function roleConnu(role: string): role is Role {
  return (ROLES as readonly string[]).includes(role);
}
