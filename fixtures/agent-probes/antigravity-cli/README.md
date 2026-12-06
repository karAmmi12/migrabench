# Sondes d'Antigravity CLI (#235)

Sorties brutes de sondes de l'image d'Antigravity CLI, lancées à la main,
hors d'`agent-run`. Ce ne sont pas des runs de contrôle : elles fixent ce que
l'outil écrit avant que le run de contrôle donne le vrai journal.

## `no-network-20261204/`

- **État** : branche `feat/235-antigravity-adapter`, commit `facc93f`, arbre
  propre, réécrit par le rebase sur `main` en `873cf66` sans changer
  `runner/agents/antigravity-cli/` ni l'adaptateur (`git diff` vide) ; image `migrabench-agent-antigravity-cli` construite depuis
  `runner/agents/antigravity-cli/Dockerfile` à ce commit,
  `sha256:a3cbeb2a05be1c0726ccfe0bbb579d030dbe04f66ee5d4dbf3d3377813a898a1`,
  Antigravity CLI 1.5.24.
- **Heure** : du 2026-12-04T16:35:06Z au 2026-12-04T16:35:47Z.
- **Commande** : conteneur sans réseau (`--network none`), clé factice
  `GEMINI_API_KEY=fake-probe-key` (aucun secret), la commande de
  l'adaptateur sous `timeout 40` :

  ```sh
  agy -p "hi" --model gemini-4-hydrogen-high --effort high \
    --dangerously-skip-permissions --output-format stream-json \
    --log-file /dev/stderr \
    --settings '{"modelProvider":"gemini","enableTerminalSandbox":false}'
  ```

- `session.jsonl` : la sortie standard (flux `stream-json`), telle quelle.
- `tool.log` : la sortie d'erreur (journal de l'outil, par
  `--log-file /dev/stderr`), suivie de la ligne `exit=124` ajoutée par la
  sonde (arrêt par `timeout`). Aucune clé ni chemin de l'hôte : le seul
  chemin personnel est `/home/node`, celui du conteneur.

Ce qu'elle montre :

- `--settings` est lu (sans clé, l'outil refuse : « modelProvider is set to
  "gemini" in settings.json, but the GEMINI_API_KEY environment variable is
  not set ») ; `--log-file /dev/stderr` écrit le journal de l'outil sur la
  sortie d'erreur.
- La session s'ouvre (`init`) sans réseau ; le modèle ne répond pas : des
  `step_update` de type `error_message` (non documenté), puis un `result`
  `ERROR`, `error: "interrupted"`, usage à 0.
- Le journal de l'outil écrit « Resolving model gemini-4-hydrogen-high » et
  « Propagating selected model override to backend: label="Gemini 4 Hydrogen
  (High)" », et l'URL de l'appel :
  `generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:streamGenerateContent`.
  Le modèle de l'URL n'a pas le suffixe d'effort.
- Il écrit aussi « Model ID gemini-4-hydrogen-high not in local config,
  defaulting to CCPA » puis « Model resolved via default », au démarrage,
  avant la résolution ci-dessus ; leur sens est à confirmer par le run de
  contrôle.
- L'outil tente la télémétrie `https://play.googleapis.com/log` même en mode
  clé d'API.
- La mise à jour automatique est coupée (« Auto-update disabled via
  environment variable AGY_CLI_DISABLE_AUTO_UPDATE »).

## `flash-lite-offline-20261206/`

Sonde hors réseau de Gemini 3.5 Flash Lite déclaré en modèle personnalisé
(ADR 0013).

- **État** : branche `feat/235-flash-lite`, commit `449b41b`, arbre propre.
  Image `migrabench-agent-antigravity-cli`
  `sha256:4b205a49164faee2e2721d75f9ee9a6591ab6382a4bdfce54c58a3dff4dfcd60`,
  Antigravity CLI 1.5.24.
- **Heure** : du 2026-12-06T21:09:10Z au 2026-12-06T21:09:32Z.
- **Montage** : celui de `../gateway-relay-offline/` (`docker run --network
  none`, `stub.mjs` en faux modèle sur le port 9000, proxy qui refuse tout
  sur le port 9001, clé factice `fake-probe-key`).
- **Fichiers** :
  - `settings.json` : le réglage que produit l'adaptateur pour
    `fixtures/control-runs/antigravity-cli-flash-lite-as-is.json` ;
  - `agy-adapter.sh` et `adapter-command.txt` : l'outil lancé avec ce
    réglage ;
  - `witnesses.sh` et `witnesses.txt` : les témoins.

Ce qu'elle montre :

- Avec le réglage de l'adaptateur, l'outil appelle
  `/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent` avec
  `thinkingLevel: HIGH`, et sort en 0.
- **Modèle absent de la liste.** Sans modèle personnalisé, l'outil refuse
  Flash Lite. Avec `--effort`, le message est « --effort is not supported for
  model » ; sans `--effort`, la sonde du 05/12 a relevé « is not recognized as
  a known model or custom model in settings ».
- **Forme de la page de réglages refusée.** La forme décrite par
  https://antigravity.google/docs/settings, lue le 05/12 (une liste, avec une
  adresse de base dans `modelName`), est refusée : « invalid value for setting
  "customModelsConfig" ». La forme acceptée, une table nommée, vient du
  binaire (`customModels[%s]: modelName is required`).
- **Effort.** `--effort xhigh` part tel quel (`XHIGH`), alors que Flash Lite ne
  documente pas ce niveau. Sans `--effort`, l'outil envoie
  `thinkingBudget: -1`, que la passerelle refuse : l'adaptateur passe toujours
  l'effort.

Ce qu'elle ne montre pas : que l'API accepte `HIGH` pour Flash Lite, et le nom
qu'elle donne au modèle. C'est le rôle de `scripts/probe-relay-antigravity.ts`,
lancé par Karim avec sa clé, avant le run de contrôle.
