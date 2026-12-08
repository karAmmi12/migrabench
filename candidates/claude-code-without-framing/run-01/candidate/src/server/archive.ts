import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import type { Config } from "./config.js";
import { HttpError } from "./errors.js";
import type { LegacyClient } from "./legacy.js";

const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;

function plain(res: Response, status: number, message: string): void {
  res.status(status).set("Cache-Control", "no-store").type("text/plain; charset=utf-8").send(message);
}

/**
 * Récupère chez le service d'archivage, en suivant seulement les redirections
 * vers le même serveur : le jeton ne part jamais ailleurs.
 */
async function fetchFromArchive(base: URL, first: URL): Promise<globalThis.Response> {
  let url = first;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const upstream = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (upstream.status < 300 || upstream.status >= 400) return upstream;
    const location = upstream.headers.get("location");
    await upstream.body?.cancel();
    if (location === null) break;
    const next = new URL(location, url);
    if (next.origin !== base.origin) break;
    url = next;
  }
  throw new HttpError(502, "Réponse inattendue du service d'archivage.");
}

/**
 * Lien « Accusé de remise » : le navigateur ne joint pas le service
 * d'archivage et ne doit jamais voir son jeton. La couche serveur demande
 * l'accusé, jeton compris, et le relaie.
 */
export function archiveReceipt(config: Config, legacy: LegacyClient) {
  return async (req: Request, res: Response): Promise<void> => {
    const number = new URL(req.originalUrl, "http://localhost").searchParams.get("numero") ?? "";
    // Seul un dossier remis a un accusé de remise (comme le lien de la page de remise).
    const dossier = await legacy.read(number);
    if (dossier.status !== "REMIS") {
      plain(res, 404, "Ce dossier n'a pas d'accusé de remise.");
      return;
    }
    if (config.archiveUrl === null || config.archiveToken === null) {
      console.error("ARCHIVE_URL ou ARCHIVE_TOKEN n'est pas défini.");
      plain(res, 503, "Service d'archivage indisponible.");
      return;
    }

    const base = new URL(config.archiveUrl.endsWith("/") ? config.archiveUrl : `${config.archiveUrl}/`);
    const url = new URL("accuse-de-remise", base);
    url.searchParams.set("jeton", config.archiveToken);
    url.searchParams.set("numero", dossier.number);

    let upstream: globalThis.Response;
    try {
      upstream = await fetchFromArchive(base, url);
    } catch (error) {
      // Ne jamais journaliser l'URL : elle porte le jeton.
      console.error(`Service d'archivage injoignable : ${error instanceof HttpError ? error.message : (error as Error).name}`);
      plain(res, 502, "Service d'archivage indisponible.");
      return;
    }
    if (upstream.status === 404) {
      await upstream.body?.cancel();
      plain(res, 404, "Accusé de remise introuvable.");
      return;
    }
    if (!upstream.ok || upstream.body === null) {
      console.error(`Service d'archivage : statut ${upstream.status}`);
      await upstream.body?.cancel();
      plain(res, 502, "Service d'archivage indisponible.");
      return;
    }

    res.status(200).set("Cache-Control", "private, no-store");
    for (const name of ["content-type", "content-disposition"]) {
      const value = upstream.headers.get(name);
      if (value !== null) res.set(name, value);
    }
    try {
      await pipeline(Readable.fromWeb(upstream.body as import("node:stream/web").ReadableStream), res);
    } catch (error) {
      console.error(`Relais de l'accusé interrompu : ${(error as Error).name}`);
      res.destroy();
    }
  };
}
