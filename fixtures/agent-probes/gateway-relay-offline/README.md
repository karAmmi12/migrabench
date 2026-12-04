# Sondes hors réseau du relais : faux modèle, fausses clés (#256)

- **État** : commit `10d5d58`, arbre portant seulement les fichiers de ces
  sondes, du 2026-12-04T22:16:40Z au 2026-12-04T22:16:45Z. Mêmes images que
  `../gateway-stack/20261204/`.
- **Montage** : `docker run --network none` ; dans le conteneur, `stub.mjs`
  joue le modèle (HTTP, 9000) et un proxy qui refuse tout (9001) ;
  `agy.sh` et `claude.sh` lancent l'outil
  (`claude.sh` avec `MODE=base` et un jeton factice).
- `antigravity.txt`, `claude-code.txt` : la requête au modèle vue par le
  faux serveur (modèle, effort, noms des champs) et les tunnels refusés ;
  les deux outils sortent en 0.
- `antigravity-effort-low.txt` : `--effort low` avec le slug `-high`, refusé
  par l'outil.
- `codex-api-key.txt` : `codex.sh` (Codex CLI 0.174.0, image
  `sha256:5163e9759b048db69f1798e7e38d9a77ebfd51f8bf5960e6f694714294c0646c`,
  `openai_base_url` vers le faux serveur), rejoué le 2026-12-04T22:29:52Z sur
  le commit `6e76970` avec les corrections de revue non commitées : la route,
  les champs du corps, les types d'outils, et la websocket essayée d'abord. Que
  `tool_search` soit exécuté par le client se voit sur la vraie pile, où la
  passerelle relaie ces requêtes (`../gateway-stack/20261204-codex-api-key/`).
