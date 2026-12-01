# Corpus de la porte d'audit (#137)

`package-lock.json` est écrit pour le banc (ce n'est pas un fichier produit
par le banc) : un lock npm v3, sans installation, qui touche les trois façons
dont la porte tire une gravité, sur la base `osv-npm-2026-12-01` :

- `minimist@1.2.5`, `lodash@4.17.15` : avis GitHub, `database_specific.severity` ;
- `axios@0.21.0` et `follow-redirects@1.13.0`, en `dev` : avis GitHub, dont
  `GHSA-62hf-57xw-28j9`, MODERATE pour GitHub et 7.5 (high) par son vecteur
  CVSS v3 ;
- `phoenix@1.5.14` : `EEF-CVE-2026-56812`, sans gravité GitHub, avec un
  vecteur CVSS v4, groupé par osv-scanner avec `GHSA-63mc-hw7g-86rr` ;
- `atez@1.0.0` : `MAL-2022-1153`, paquet malveillant, sans gravité ni
  vecteur.

La sortie d'osv-scanner sur ce lock est copiée dans
`tests/fixtures/probe137-c05681b/corpus/`.
