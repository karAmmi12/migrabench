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
