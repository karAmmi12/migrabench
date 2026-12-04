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
