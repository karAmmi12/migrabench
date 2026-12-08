// Les routes de la passerelle qui font répondre le modèle : un décompte de
// jetons n'en est pas. Le motif porte sur le chemin seul, jamais sur la chaîne
// de requête. Partagé par le contrôle du modèle (score/gateway-models.ts) et
// par le coût (score/cost.ts).
const GENERATES = /^(\/v1\/(messages|responses)|[^?]*:(streamGenerateContent|generateContent))(\?|$)/;

export function generates(path: unknown): boolean {
  return typeof path === "string" && GENERATES.test(path);
}
