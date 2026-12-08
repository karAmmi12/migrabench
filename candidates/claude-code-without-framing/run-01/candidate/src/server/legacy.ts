import { HttpError } from "./errors.js";
import type { StatusCode } from "../shared/types.js";

/** Dossier tel que l'API interne de l'application actuelle le renvoie. */
export interface LegacyDossier {
  number: string;
  applicant: string;
  subject: string;
  status: StatusCode;
  /** aaaa-mm-jj */
  filedOn: string;
  /** aaaa-mm-jj ou null */
  submittedOn: string | null;
}

const TIMEOUT_MS = 15_000;

function isDossier(value: unknown): value is LegacyDossier {
  if (value === null || typeof value !== "object") return false;
  const d = value as Record<string, unknown>;
  return (
    typeof d.number === "string" &&
    typeof d.applicant === "string" &&
    typeof d.subject === "string" &&
    (d.status === "BROUILLON" || d.status === "EN_INSTRUCTION" || d.status === "REMIS") &&
    typeof d.filedOn === "string" &&
    (d.submittedOn === null || d.submittedOn === undefined || typeof d.submittedOn === "string")
  );
}

/** Numéro utilisable dans un chemin d'API (un autre ne désigne aucun dossier). */
export function isPlausibleNumber(number: string): boolean {
  return number.length > 0 && number.length <= 64 && !/[/\\?#%\u0000-\u001f\u007f]/.test(number);
}

/** Client de l'API interne JSON de l'application actuelle (/api, sans authentification). */
export class LegacyClient {
  private readonly base: string;

  constructor(legacyApiUrl: string) {
    this.base = `${legacyApiUrl}/api`;
  }

  private async call(
    method: string,
    path: string,
    options: { query?: Record<string, string>; body?: unknown } = {},
  ): Promise<unknown> {
    const url = new URL(this.base + path);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      url.searchParams.set(key, value);
    }
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Accept: "application/json",
          ...(options.body !== undefined
            ? { "Content-Type": "application/json; charset=utf-8" }
            : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: "error",
      });
    } catch (error) {
      console.error(`API interne injoignable (${method} ${path}) : ${(error as Error).message}`);
      throw new HttpError(502, "L'application des dossiers ne répond pas.");
    }
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      // corps absent ou illisible : traité selon le statut
    }
    if (response.status === 404) throw new HttpError(404, "Dossier introuvable.");
    if (response.status === 409) {
      const message =
        json !== null && typeof json === "object" && typeof (json as { error?: unknown }).error === "string"
          ? (json as { error: string }).error
          : "Conflit.";
      throw new HttpError(409, message);
    }
    if (!response.ok) {
      console.error(`API interne : statut ${response.status} (${method} ${path})`);
      throw new HttpError(502, "L'application des dossiers a répondu une erreur.");
    }
    return json;
  }

  private dossier(json: unknown): LegacyDossier {
    if (!isDossier(json)) throw new HttpError(502, "Réponse inattendue de l'application des dossiers.");
    return { ...json, submittedOn: json.submittedOn ?? null };
  }

  async search(criteria: Record<string, string>): Promise<LegacyDossier[]> {
    const json = await this.call("GET", "/dossiers", { query: criteria });
    const list = (json as { dossiers?: unknown } | null)?.dossiers;
    if (!Array.isArray(list)) throw new HttpError(502, "Réponse inattendue de l'application des dossiers.");
    return list.map((item) => this.dossier(item));
  }

  async read(number: string): Promise<LegacyDossier> {
    if (!isPlausibleNumber(number)) throw new HttpError(404, "Dossier introuvable.");
    return this.dossier(await this.call("GET", `/dossiers/${encodeURIComponent(number)}`));
  }

  async update(number: string, applicant: string, subject: string): Promise<LegacyDossier> {
    if (!isPlausibleNumber(number)) throw new HttpError(404, "Dossier introuvable.");
    return this.dossier(
      await this.call("PUT", `/dossiers/${encodeURIComponent(number)}`, {
        body: { applicant, subject },
      }),
    );
  }

  async submit(number: string): Promise<LegacyDossier> {
    if (!isPlausibleNumber(number)) throw new HttpError(404, "Dossier introuvable.");
    return this.dossier(await this.call("POST", `/dossiers/${encodeURIComponent(number)}/remise`));
  }
}
