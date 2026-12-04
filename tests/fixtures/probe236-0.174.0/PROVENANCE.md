# Provenance : sonde de Codex CLI derrière la passerelle (#236)

Vraies sorties, 2026-12-04T16:20Z, sur le Mac de Karim : Codex CLI 0.174.0
(image `migrabench-agent-codex`), la passerelle du banc, un réseau Docker
interne, et un **faux serveur de modèle** sur l'hôte à la place d'Ollama
(aucun modèle chargé ; le texte et l'usage 100/5 viennent de lui). Pas un run
de contrôle.

Commande : `codex exec --json --dangerously-bypass-approvals-and-sandbox
--skip-git-repo-check --oss --local-provider ollama --model gpt-oss:20b
-c 'model_reasoning_effort="high"' -c model_context_window=65536 "<prompt>"`,
avec `CODEX_OSS_BASE_URL=http://gateway:8080/v1`.

| Fichier | Contenu |
|---|---|
| `session.jsonl` | la sortie standard de Codex, entière |
| `gateway.jsonl` | la sortie de la passerelle, entière |
| `rollout.jsonl` | le fichier de session de Codex, réduit aux lignes `session_meta`, `turn_context` et `token_count`, et à leurs champs lus |

Constats : Codex sonde `GET /v1/models`, `/api/version`, `/api/tags`, envoie
`reasoning.effort` `high` avec le modèle déclaré, et tente `github.com:443`,
refusé. Un premier essai sans la route `/v1/models` s'arrête sur « OSS setup
failed ».
