// Adaptateur d'outil de `migrabench agent-run` (spec de l'étape 6, « Outils,
// modèles et accès » et « `migrabench agent-run` », ADR 0012). Un adaptateur
// dit comment lancer son outil dans un conteneur et comment lire son journal ;
// le modèle, l'effort et le mode d'accès viennent toujours de la
// configuration, jamais de l'adaptateur (exigence « entreprise »).
import type { ACCESS_MODES, ConfigurationFile } from "../../score/configuration.ts";
import type { SessionContext } from "../../score/session-models.ts";
import type { GatewayRules } from "./gateway/gateway.ts";

export type AccessMode = (typeof ACCESS_MODES)[number];

// Ce qu'agent-run lit du journal d'un lancement (revue de conception de
// #234, points A4, C2 et C3).
export interface SessionReading {
  // La session de l'outil s'est ouverte : rien ne précède cette ligne qui
  // vienne du modèle.
  started: boolean;
  // Mode d'accès que montre le journal ; absent si la valeur relevée n'est
  // celle d'aucun mode connu.
  access?: AccessMode;
  // Valeur relevée telle quelle, pour le diagnostic.
  accessSeen?: string;
  toolVersion?: string;
  // Le modèle a répondu au moins une fois.
  modelAnswered: boolean;
  // L'outil s'est arrêté sur la limite d'usage de son accès.
  usageLimit?: true;
}

// Réseau d'un agent derrière la passerelle du banc (#236) : la liste de ce
// qu'elle laisse passer, et les variables qui y conduisent l'outil.
export interface AgentNetwork {
  rules: GatewayRules;
  env: Record<string, string>;
}

export interface AgentAdapter {
  // Identifiant de l'outil dans les configurations.
  tool: string;
  // Nom de l'outil, dans les messages.
  name: string;
  image: string;
  // Dossier du Dockerfile de l'image, depuis la racine du dépôt.
  dockerfileDir: string;
  // Nom du journal dans la provenance d'un run (score/cost.ts).
  journalName: string;
  // Commande qui affiche la version de l'outil dans l'image.
  versionCommand: readonly string[];
  // Variables du shell passées au conteneur par leur seul nom, et variables
  // refusées si elles sont présentes : elles donneraient un autre accès que
  // celui déclaré.
  credentials(mode: AccessMode): { passed: string[]; refused: string[] };
  // Comment obtenir le secret d'un mode, dans le refus d'un prérequis.
  credentialHint(mode: AccessMode): string;
  // Étiquette qui remplace chaque secret passé, dans les journaux et la
  // sortie versionnés.
  secretLabels: Readonly<Record<string, string>>;
  command(prompt: string, configuration: ConfigurationFile): string[];
  readSession(journal: string, context?: SessionContext): SessionReading;
  // L'outil nomme son modèle autrement que l'API : la configuration doit
  // déclarer `apiModel` (#256, B1).
  needsApiModel?: true;
  // L'adaptateur sait déclarer à l'outil un modèle hors de sa liste
  // (`customModel` de la configuration, G7 de #237).
  canDeclareCustomModel?: true;
  // Le réseau de l'agent derrière la passerelle. Avec un relais, les secrets
  // vont à la passerelle, jamais au conteneur de l'agent (#256, A5).
  // `modelServer` : le serveur de modèle local,
  // vu de la passerelle.
  network?(configuration: ConfigurationFile, modelServer: string): AgentNetwork;
  // Où l'outil lit les skills d'un projet, depuis son dossier de travail (spec
  // 07, « Le kit de cadrage ») ; absent, l'outil n'a pas de run cadré.
  skillsDirectory?: string;
  // Dossier des fichiers de session de l'outil dans le conteneur.
  sessionDirectory?: string;
  // Nom du journal de l'outil versionné à côté de son journal, quand l'outil
  // l'écrit sur sa sortie d'erreur, capturée par l'hôte hors de portée de
  // l'agent (Antigravity CLI, #235, C2).
  toolLog?: string;
}
