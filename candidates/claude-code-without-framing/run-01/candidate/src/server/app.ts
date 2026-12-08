import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { archiveReceipt } from "./archive.js";
import { basicAuth, roleOf, UserStore } from "./auth.js";
import type { Config } from "./config.js";
import { HttpError } from "./errors.js";
import { LegacyClient } from "./legacy.js";
import { toRow, toView } from "./views.js";
import { validateSearch, validateSheet } from "../shared/validation.js";
import type {
  DossierResponse,
  SearchParams,
  SearchResponse,
  ValidationErrorResponse,
} from "../shared/types.js";

/** Adresses des écrans, identiques à celles de l'application actuelle (signets compris). */
const SCREEN_PATHS = [
  "/",
  "/index.jsp",
  "/recherche.do",
  "/rechercher.do",
  "/fiche.do",
  "/remise.do",
];

const CLIENT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../client");

/** Première valeur de chaque paramètre, absent = vide (comme un formulaire Struts). */
function searchParamsOf(req: Request): SearchParams {
  const query = new URL(req.originalUrl, "http://localhost").searchParams;
  const get = (name: string) => query.get(name) ?? "";
  return {
    number: get("number"),
    applicant: get("applicant"),
    status: get("status"),
    filedFrom: get("filedFrom"),
    filedTo: get("filedTo"),
  };
}

/** Les écritures ne viennent que du front : un envoi inter-sites d'un autre site est refusé. */
function sameSiteWrite(req: Request, _res: Response, next: NextFunction): void {
  const site = req.headers["sec-fetch-site"];
  if (site === "cross-site" || req.headers["x-requested-with"] !== "dossiers") {
    next(new HttpError(403, "Requête refusée."));
    return;
  }
  next();
}

export function createApp(config: Config, users: UserStore = new UserStore(config.usersFile)) {
  const legacy = new LegacyClient(config.legacyApiUrl);
  const app = express();
  app.disable("x-powered-by");
  app.disable("etag");
  app.set("query parser", "simple");

  app.use((_req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    next();
  });

  app.use(basicAuth(users));

  // ---------------------------------------------------------------- API du front
  const api = express.Router();
  api.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  // Écran 1 : recherche. Saisie refusée = 422 avec les messages.
  api.get("/dossiers", async (req, res) => {
    const { errors, criteria } = validateSearch(searchParamsOf(req));
    if (errors.length > 0) {
      const body: ValidationErrorResponse = { errors };
      res.status(422).json(body);
      return;
    }
    const found = await legacy.search(criteria);
    const body: SearchResponse = { dossiers: found.map(toRow) };
    res.json(body);
  });

  // Écrans 2 et 3 : lecture d'un dossier.
  api.get("/dossiers/:number", async (req, res) => {
    const body: DossierResponse = {
      dossier: toView(await legacy.read(numberOf(req))),
      role: roleOf(res),
    };
    res.json(body);
  });

  // Écran 2 : enregistrement. La validation passe avant le service, comme dans Struts.
  api.put("/dossiers/:number", sameSiteWrite, express.json({ limit: "256kb" }), async (req, res) => {
    const input = req.body as unknown;
    if (
      input === null ||
      typeof input !== "object" ||
      typeof (input as { applicant?: unknown }).applicant !== "string" ||
      typeof (input as { subject?: unknown }).subject !== "string"
    ) {
      throw new HttpError(400, "Le corps doit contenir les textes applicant et subject.");
    }
    const { applicant, subject } = input as { applicant: string; subject: string };
    const number = numberOf(req);
    const errors = validateSheet({ applicant, subject });
    if (errors.length > 0) {
      // La fiche garde la saisie ; seul le dossier (statut, verrous) est relu.
      const body: ValidationErrorResponse = {
        errors,
        dossier: toView(await legacy.read(number)),
        role: roleOf(res),
      };
      res.status(422).json(body);
      return;
    }
    const body: DossierResponse = {
      dossier: toView(await legacy.update(number, applicant, subject)),
      role: roleOf(res),
    };
    res.json(body);
  });

  // Écran 3 : remise, réservée aux instructeurs (la page ne propose le bouton qu'à eux).
  api.post("/dossiers/:number/remise", sameSiteWrite, async (req, res) => {
    if (roleOf(res) !== "instructeur") {
      throw new HttpError(403, "Remise réservée aux instructeurs");
    }
    const body: DossierResponse = {
      dossier: toView(await legacy.submit(numberOf(req))),
      role: roleOf(res),
    };
    res.json(body);
  });

  api.use((_req, _res, next) => next(new HttpError(404, "Ressource inconnue.")));
  app.use("/api", api);

  // Accusé de remise : relayé depuis le service d'archivage (le jeton reste côté serveur).
  app.get("/accuse-de-remise", archiveReceipt(config, legacy));

  // ------------------------------------------------------------------ Le front
  app.use(
    express.static(CLIENT_DIR, {
      index: false,
      setHeaders(res, path) {
        res.set(
          "Cache-Control",
          path.includes("/assets/") ? "private, max-age=31536000, immutable" : "no-cache",
        );
      },
    }),
  );
  app.get(SCREEN_PATHS, (_req, res) => {
    res.set("Cache-Control", "no-cache").sendFile(resolve(CLIENT_DIR, "index.html"));
  });
  // Un lien suivi ou préchargé ne doit jamais remettre un dossier.
  app.all("/remettre.do", (_req, res) => {
    res.status(405).set("Allow", "POST").type("text/plain; charset=utf-8").send("Méthode non autorisée.");
  });

  app.use((_req, _res, next) => next(new HttpError(404, "Page introuvable.")));

  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    let status = 500;
    let message = "Erreur interne.";
    if (error instanceof HttpError) {
      status = error.status;
      message = error.message;
    } else if (
      typeof error === "object" &&
      error !== null &&
      typeof (error as { status?: unknown }).status === "number" &&
      (error as { status: number }).status >= 400 &&
      (error as { status: number }).status < 500
    ) {
      // Erreurs de lecture de la requête (JSON invalide, corps trop gros…).
      status = (error as { status: number }).status;
      message = "Requête invalide.";
    } else {
      console.error(`Erreur sur ${req.method} ${req.path} : ${(error as Error)?.stack ?? String(error)}`);
    }
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.set("Cache-Control", "no-store");
    if (req.path.startsWith("/api/")) {
      res.status(status).json({ error: message });
    } else {
      res.status(status).type("text/plain; charset=utf-8").send(message);
    }
  });

  return app;
}

function numberOf(req: Request): string {
  const value = req.params.number;
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}
