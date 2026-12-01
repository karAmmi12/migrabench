// Contexte d'une porte (spec de l'étape 4, « Registre, contexte et ordre ») :
// ce que le runner fournit à chaque porte. Une porte ne touche jamais Docker
// ni la chaîne des requêtes témoins : elle passe par ce contexte.
import type { WitnessPosition } from "../runner/access-log.ts";
import type { StartFailure } from "../runner/candidate-runtime.ts";
import type { ContainerUser } from "../runner/container-user.ts";
import type { InternalResponse } from "../shared/internal-api.ts";

export interface GateContext {
  // Adresse du candidat vue du banc.
  candidateUrl: string;
  // Dossier du candidat tel qu'il a été remis, et sa copie construite.
  candidateDir: string;
  builtCopyDir: string;
  // Dossier `fetch` de la construction (runner/build.ts) : la copie où
  // `npm ci --ignore-scripts` a installé les dépendances, sans code du
  // candidat. La porte d'audit y lit l'arbre installé (#137).
  fetchedDir: string;
  // Résultat de l'oracle de la mesure et HAR de ses scénarios.
  oracle: { resultFile: string; harFiles: readonly string[] };
  // Journal d'accès figé à la clôture, avec la position des requêtes
  // témoins : présent pour les portes de la clôture seulement (la porte du
  // relais), une fois le journal contrôlé `ok`.
  accessLog?: { file: string; digest: string; witnesses: readonly WitnessPosition[] };
  // Dossier des bruts de la mesure : une porte y écrit sous `gates/<porte>/`
  // (gates/raw.ts) et cite chaque brut par son empreinte (ADR 0005).
  rawDir: string;
  // Client de l'API interne du legacy, en lecture seulement.
  internalApi: { get(path: string): Promise<InternalResponse> };
  // Jeton du navigateur de la mesure (shared/browser-token.ts) : ouvre le
  // passerelle CDP du service `browser` (gates/cdp-browser.ts, #134).
  browserToken: string;
  // Image d'exécution du banc (ADR 0007), utilisateur de ses conteneurs et
  // limites de mémoire et de CPU de la construction : une porte qui lance un
  // outil sur la copie construite le fait dans cette image (porte tsc, #136).
  runtime: { image: string; user: ContainerUser; memoryBytes: number; cpus: number };
  // Redémarre le legacy, recrée le candidat, attend qu'ils soient sains et
  // envoie la requête témoin `start-N` suivante. Un échec lève StackIncident.
  restartLegacy(): Promise<void>;
  // Interrompu au délai de la porte : une porte qui le peut s'arrête alors.
  signal: AbortSignal;
}

// Issues d'un redémarrage du legacy qui échoue : celles de la phase de
// démarrage (runner/verdict.ts). Pile en échec : mesure invalide ; candidat
// recréé qui ne redevient pas disponible : échec du candidat, comme au
// premier démarrage (décision de Karim, #124).
export type StackIncidentOutcome = "stack-failed-before-candidate" | "stack-not-from-this-copy" | "access-log-inactive" | StartFailure;

// Échec d'un redémarrage du legacy demandé par une porte :
// jamais une erreur de porte. Le registre la laisse passer, et le runner la
// range dans la phase en cours avec son issue et sa preuve.
export class StackIncident extends Error {
  readonly outcome: StackIncidentOutcome;
  readonly detail: string | undefined;
  constructor(outcome: StackIncidentOutcome, detail?: string) {
    super(`Stack incident during a gate: ${outcome}`);
    this.name = "StackIncident";
    this.outcome = outcome;
    this.detail = detail;
  }
}
