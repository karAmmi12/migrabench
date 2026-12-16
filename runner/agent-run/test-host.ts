// Hôte de test de la pile fournie (#330, demande de Karim du 16/12) : la CI
// seulement, un runner hébergé par GitHub sous Linux. La machine de campagne
// est un Mac : la plateforme, lue par Node (os.platform), ne peut pas y valoir
// `linux`, même si les variables de la CI sont posées par erreur dans son
// shell. Ailleurs, l'option de la pile fournie est refusée pour tout run,
// contrôle compris, tant qu'elle n'est pas branchée sur le kit de cadrage
// (#312).
//
// Variables de la documentation de GitHub Actions, lue le 16/12
// (docs.github.com/en/actions/reference/workflows-and-actions/variables) : CI
// et GITHUB_ACTIONS valent toujours `true` ; RUNNER_ENVIRONMENT vaut
// `github-hosted` ou `self-hosted`.
export function isCiTestHost(platform: NodeJS.Platform, env: Readonly<Record<string, string | undefined>>): boolean {
  return platform === "linux" && env["CI"] === "true" && env["GITHUB_ACTIONS"] === "true" && env["RUNNER_ENVIRONMENT"] === "github-hosted";
}
