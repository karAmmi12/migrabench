# Les deux outils du relais sur la vraie pile Docker (#256)

- **État** : commit `10d5d58`, arbre propre (script jetable sous `.probes/`,
  ignoré, copié ici en `stack.ts.txt`), le 2026-12-04T22:16:28Z, fin le 2026-12-04T22:16:40Z.
- **Montage** : vraie passerelle, vrai réseau interne, sonde d'isolement
  d'`agent-run`, puis l'agent avec un **secret factice** : une requête part
  vers la vraie API de chaque fournisseur, qui la refuse. Aucun quota.
- **Images** :

```
migrabench-agent-claude-code:latest sha256:f52ffeb8812f3fb990038fe41eb775a335db14c80acd8c3041b42ef87f23b986
migrabench-agent-antigravity-cli:latest sha256:f04b7af45c6c901920f01051a70f2b1ff01c1571d83cf52b214ac0e6afd07960
migrabench-gateway:latest sha256:8fce73a1fce24813fee251f7bf73d64e7552fc42217790b222ad0c5424a542ca
```

`output.txt` : la sortie, chemins, nom d'utilisateur et identifiants de
session remplacés.
