# Provenance : sonde de #137 sur le commit `c05681b`

Copies, sans aucune modification (vérifiées avec `cmp`), des sorties écrites
le 2026-12-01 à 14:51:52Z par la sonde `.probes/137/probe.sh` (dossier ignoré
par Git), sur un arbre propre au commit `c05681b` (`git status --porcelain`
vide). La sonde lance l'image officielle d'osv-scanner 2.7.1
(`ghcr.io/google/osv-scanner:v2.7.1@sha256:a70ffffc…3e4cde`, `linux/arm64`),
sans réseau (`--network none`), sur une copie du seul lock :

```sh
docker run --rm --network none -v <base>:/db:ro -v <lock>:/lock:ro -v <out>:/out \
  -e OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY=/db <image> scan source --offline \
  --format json --all-packages --all-vulns --output-file /out/osv-scanner.json \
  -L /lock/package-lock.json
```

puis la même commande sans `--format json` ni `--output-file`, pour le
tableau de l'outil. La base est `all.zip` de sha256 `efab081f…5774c1`, celle de
la Release `osv-npm-2026-12-01` (gates/tools/osv/db.json).

| Dossier | Lock | Code | Relevé |
|---|---|---|---|
| `trial/` | `fixtures/trial-candidates/claude-code-20261126/candidate/package-lock.json` | 0 | 210 paquets, aucun avis |
| `reference/` | `fixtures/reference-candidate/package-lock.json` | 128 | « found 0 packages », « No package sources found » : pas de sortie JSON |
| `corpus/` | `tests/fixtures/audit-corpus/package-lock.json` | 1 | 6 paquets ; `table.txt` : « 38 known vulnerabilities (1 Critical, 16 High, 19 Medium, 1 Low, 1 Unknown) » |

Chaque dossier garde `code.txt` (code de sortie) et `stderr.txt` ; `trial/` et
`corpus/` gardent `osv-scanner.json`, `corpus/` garde `table.txt`.

Relevé sur la forme :

- un paquet de dev porte `"dependency_groups": ["dev"]` (ou `["dev",
  "optional"]`), un paquet de production n'a pas ce champ ;
- chaque paquet touché a `vulnerabilities[]` (l'avis OSV complet, dont
  `database_specific.severity` et `severity[]`) et `groups[]` (`ids`,
  `aliases`, `max_severity`, le score CVSS calculé par l'outil, `""` sans
  vecteur) ;
- `phoenix` : un groupe de deux avis, `EEF-CVE-2026-56812` (sans gravité
  GitHub, vecteur CVSS v4) et `GHSA-63mc-hw7g-86rr` (MODERATE) ;
- un lock illisible (essai de la même sonde, non copié) donne le code 127 et
  « extraction failed on specified lockfile ».
