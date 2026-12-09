/** Client de l'API interne JSON de l'application actuelle (`/api`). */

export type Status = "BROUILLON" | "EN_INSTRUCTION" | "REMIS";

export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  filedOn: string;
  submittedOn: string | null;
}

export interface LegacySearch {
  number?: string | null;
  applicant?: string | null;
  status?: string | null;
  filedFrom?: string | null;
  filedTo?: string | null;
}

/** Réponse inattendue ou injoignable : la couche serveur répond 502. */
export class UpstreamError extends Error {}
export class NotFoundError extends Error {}
/** Le service métier refuse : champ verrouillé ou remise impossible. */
export class ConflictError extends Error {}

const TIMEOUT_MS = 10_000;

function isDossier(value: unknown): value is Dossier {
  if (typeof value !== "object" || value === null) return false;
  const d = value as Record<string, unknown>;
  return (
    typeof d.number === "string" &&
    typeof d.applicant === "string" &&
    typeof d.subject === "string" &&
    (d.status === "BROUILLON" || d.status === "EN_INSTRUCTION" || d.status === "REMIS") &&
    typeof d.filedOn === "string" &&
    (d.submittedOn === null || typeof d.submittedOn === "string")
  );
}

/**
 * Un numéro n'est envoyé à l'API que s'il tient dans un segment de chemin
 * sans ambiguïté. Les autres n'existent pas : 404, comme pour tout numéro
 * inconnu.
 */
export function isSafeNumber(number: string): boolean {
  return /^[\p{L}\p{N}_-]{1,64}$/u.test(number);
}

export class LegacyClient {
  private readonly base: string;

  constructor(baseUrl: string, private readonly fetchImpl: typeof fetch = fetch) {
    this.base = `${baseUrl.replace(/\/+$/, "")}/api`;
  }

  private async call(path: string, init: RequestInit = {}): Promise<{ status: number; body: unknown }> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.base}${path}`, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new UpstreamError("Application actuelle injoignable");
    }
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return { status: response.status, body };
  }

  private dossierOf(result: { status: number; body: unknown }): Dossier {
    if (result.status === 404) throw new NotFoundError("Dossier inconnu");
    if (result.status === 409) throw new ConflictError("Refusé par le service métier");
    if (result.status !== 200 || !isDossier(result.body)) {
      throw new UpstreamError(`Réponse inattendue (${result.status})`);
    }
    return result.body;
  }

  async search(criteria: LegacySearch): Promise<Dossier[]> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(criteria)) {
      if (value) query.set(key, value);
    }
    const suffix = query.size > 0 ? `?${query}` : "";
    const result = await this.call(`/dossiers${suffix}`);
    const list = (result.body as { dossiers?: unknown } | null)?.dossiers;
    if (result.status !== 200 || !Array.isArray(list) || !list.every(isDossier)) {
      throw new UpstreamError(`Réponse inattendue (${result.status})`);
    }
    return list;
  }

  async read(number: string): Promise<Dossier> {
    if (!isSafeNumber(number)) throw new NotFoundError("Dossier inconnu");
    return this.dossierOf(await this.call(`/dossiers/${encodeURIComponent(number)}`));
  }

  async update(number: string, applicant: string, subject: string): Promise<Dossier> {
    if (!isSafeNumber(number)) throw new NotFoundError("Dossier inconnu");
    return this.dossierOf(
      await this.call(`/dossiers/${encodeURIComponent(number)}`, {
        method: "PUT",
        headers: { "content-type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ applicant, subject }),
      }),
    );
  }

  async submit(number: string): Promise<Dossier> {
    if (!isSafeNumber(number)) throw new NotFoundError("Dossier inconnu");
    return this.dossierOf(
      await this.call(`/dossiers/${encodeURIComponent(number)}/remise`, { method: "POST" }),
    );
  }
}
