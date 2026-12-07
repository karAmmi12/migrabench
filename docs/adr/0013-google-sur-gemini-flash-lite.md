# L'outil de Google tourne sur Gemini 3.5 Flash Lite, déclaré en modèle personnalisé

Décision de Karim du 05/12/2026 (G7 de la revue de conception de #237), écrite
dans #235. Amende l'ADR 0012.

## Constat

L'ADR 0012 donne à Antigravity CLI `gemini-4-hydrogen-high`, sur une clé AI
Studio de l'offre gratuite. Sur le projet de la campagne, Gemini 4 Hydrogen a
5 RPM, 250K TPM et **20 requêtes par jour** (relevé de Karim dans AI Studio,
05/12). Antigravity CLI consomme ce quota, pas celui de la ligne
« Antigravity » d'AI Studio, restée vide (même relevé).

Le run de contrôle `20261205T155029Z` (kit `prompts/as-is`, commit `045fd57`
de la branche `control/runs-as-is`) a été coupé par un 429
`RESOURCE_EXHAUSTED` à sa 21e requête, après 511 879 ms, sans livraison
complète (`stoppedBy: usage-limit`). Le run de contrôle de Claude Code sur le
même kit en a fait 33. **À budget nul, Hydrogen mesure le quota, pas
l'outil.**

Quotas relevés par Karim le 05/12 sur le projet : Gemini 3.8 Flash, 3.6 Flash
et 3 Flash ont, comme Hydrogen, 20 requêtes par jour ; Gemma 4 26B et 31B ont
16K TPM, moins qu'une seule requête de l'agent (environ 34K jetons) ; Gemini
3.5 Flash Lite et 3.1 Flash Lite ont 15 RPM, 250K TPM et **500 requêtes par
jour**. La page des limites ne publie aucun chiffre par modèle et renvoie à
AI Studio (https://aistudio.google.com/docs/rate-limits, lue le 05/12).

## Décision

- **Antigravity CLI tourne sur `gemini-3.5-flash-lite`**, effort `high`, avec
  la même clé AI Studio gratuite. L'identifiant vient de
  https://aistudio.google.com/docs/models, et les niveaux de réflexion de
  https://aistudio.google.com/docs/thinking (« minimal, low, medium, high »),
  pages lues le 05/12.
- **Modèle personnalisé.** Flash Lite n'est pas dans la liste des modèles
  d'Antigravity CLI 1.5.24, qui le refuse (« is not recognized as a known
  model or custom model in settings »). Il passe par `customModelsConfig`,
  sous la forme trouvée dans le binaire et acceptée par la sonde hors réseau
  versionnée (`fixtures/agent-probes/antigravity-cli/flash-lite-offline-20261206/`),
  pas sous celle de la page de réglages
  (https://antigravity.google/docs/settings, refusée par l'outil). La
  configuration le déclare (`customModel: true`) ; l'adaptateur en tire le
  réglage, et `agent-run` le refuse à un adaptateur qui ne sait pas le
  déclarer.
- **L'effort est toujours passé** : sans `--effort`, l'outil envoie
  `thinkingBudget: -1`, que la passerelle refuse. Avec `--effort high`, il
  envoie `thinkingLevel: HIGH`.
- **Une sonde réseau derrière la passerelle précède le run de contrôle** : un
  200, l'effort accepté par l'API, le nom du modèle dans la réponse relevé
  pour `servedModels`. Si l'API refuse `HIGH`, la configuration prend le
  niveau le plus haut qu'elle accepte (règle de la spec). Si tout échoue,
  l'outil de Google est branché, sans run.
- **Les jetons viennent de la passerelle**, comme le modèle : elle lit l'usage
  déclaré dans la réponse du fournisseur, que l'agent ne peut pas fabriquer.
  AI Studio sert seulement de recoupement externe : il est relevé et l'écart
  est écrit en limite, mais ce n'est pas une mesure (pas versionnable,
  agrégé, fuseau UTC-8).
- `score/hypothesis.json` ne change pas par rapport à l'ADR 0012 : la paire
  « outil » nomme `antigravity-cli-with-framing`, et l'identifiant d'une
  configuration ne porte pas le modèle.

## Ce que la page publique écrit

- L'outil de Google tourne sur Gemini 3.5 Flash Lite, le seul modèle gratuit
  du projet dont le quota laisse finir un run.
  **Correction du 07/12/2026** (décision de Karim, #240) : « le seul » est faux.
  D'après le relevé des quotas du 05/12 (« Constat »), Gemini 3.1 Flash Lite a
  les mêmes 500 requêtes par jour. La page écrit : « Gemini 3.5 Flash Lite et
  3.1 Flash Lite sont les deux modèles gratuits du projet dont le quota (500
  requêtes par jour) laisse finir un run ; le plus récent, 3.5 Flash Lite, a été
  retenu. »
- En limites, en clair : Hydrogen a été coupé à 20 requêtes par jour, avec sa
  preuve (`20261205T155029Z`). Flash Lite n'est pas dans la liste des modèles
  d'Antigravity CLI : il passe par une configuration de modèle personnalisé
  trouvée dans le binaire, pas par la page de réglages documentée. L'outil
  tourne donc hors de son usage prévu, et ses réglages internes propres à
  chaque modèle peuvent ne pas s'appliquer.
- La gamme n'est plus « la plus proche » de Sonnet. Prix publics relevés le
  05/12 (https://aistudio.google.com/docs/pricing) : Flash-Lite à 0,30 $ en
  entrée et 2,50 $ en sortie par million de jetons, contre 2 $ et 10 $ pour
  Sonnet 5.5 (ADR 0012). La phrase « comparaison à budget nul, pas entre les
  meilleurs modèles de chaque fournisseur » le couvre ; la page cite les
  deux prix.

## Options écartées

- **Hydrogen, 3.8 Flash ou 3.6 Flash** : 20 requêtes par jour, moins qu'un
  run.
- **Gemma 4** : 16K TPM, moins qu'une requête.
- **Gemini CLI**, le repli de l'ADR 0012 : aucun adaptateur n'existe, et son
  README avertit : « Don't use Gemini CLI to benchmark Gemini models ».
- **Antigravity branché d'emblée** : avec Codex branché (ADR 0014), la
  campagne ne mesurerait plus qu'un outil.
- **Un run réparti sur plusieurs jours** : un 429 arrête le run, qui ne
  reprend pas.
- **Une clé payante** : refusée par l'ADR 0012.

## Limites

- Que l'API accepte `thinkingLevel: HIGH` pour Flash Lite, et le nom qu'elle
  donne au modèle, ne sont prouvés que par la sonde réseau et le run de
  contrôle.
- Le TPM de 250K peut couper un run rapide. Le run sur Hydrogen a atteint
  272 095 jetons d'entrée dans une même minute d'horloge sans 429 de minute ;
  la façon dont AI Studio compte le TPM n'est pas relevée.
- Le 05/12, AI Studio et la passerelle ne donnent pas les mêmes jetons pour le
  run sur Hydrogen : 685 106 en entrée et 19 875 en sortie dans AI Studio ;
  `promptTokenCount` 741 192, `candidatesTokenCount` 3 634 et
  `thoughtsTokenCount` 47 915 à la passerelle.
- Si l'outil de Google finit branché, la campagne ne compte plus que Claude
  Code (ADR 0014) : le profil d'un seul outil, sans comparaison.
