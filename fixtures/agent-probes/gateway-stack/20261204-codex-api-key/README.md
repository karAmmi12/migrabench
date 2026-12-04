# Codex en mode clé d'API sur la vraie pile Docker (#256, B7)

- **État** : commit `b18b194`, arbre propre (script jetable sous `.probes/`,
  ignoré, copié ici en `stack.ts.txt`), du 2026-12-04T22:22:43Z au
  2026-12-04T22:23:01Z.
- **Images** : `migrabench-agent-codex`
  `sha256:5163e9759b048db69f1798e7e38d9a77ebfd51f8bf5960e6f694714294c0646c`,
  `migrabench-gateway`
  `sha256:f889f362430f5d6c0f8abd7b1611b511da364274dae48f8d7126d508e4f6863f`.
- **Montage** : vraie passerelle, sonde d'isolement, puis `codex exec` avec une
  **clé factice** posée par la passerelle ; la vraie API la refuse (401).

Codex essaie d'abord une websocket (`GET /v1/responses`, refusée), puis passe en
HTTPS : modèle et effort sont alors lus par la passerelle. La réponse du
fournisseur cite la clé qu'il refuse, masquée par lui : depuis, la passerelle
ne relève plus le message d'une erreur 401.
