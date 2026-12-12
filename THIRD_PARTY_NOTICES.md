# Notices des contenus tiers

Contenus versionnés ou publiés par ce dépôt qui ne sont pas couverts par ses
licences (voir `LICENSING.md`). Inventaire complet et sources : issue #206.

Les dépendances (`npm`, Maven, images Docker) ne sont pas versionnées ici :
elles s'installent ou se tirent sous leurs propres licences.

## React, React DOM, Scheduler

Code compilé de `react` 19.3.1, `react-dom` 19.3.1 et `scheduler` 0.28.0,
contenu dans le bundle du candidat d'essai que reproduisent les fichiers HAR
de `tests/fixtures/local-9d1b088/`. Versions lues dans le
`package-lock.json` du candidat d'essai.

```
MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Vite

Le même bundle contient du code ajouté par `vite` 8.4.0.

```
MIT License

Copyright (c) 2019-present, VoidZero Inc. and Vite contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Bases OSV

Les Releases `osv-npm-2026-12-11` et `osv-maven-2026-12-11`, les bases
refigées en phase D (`gates/tools/osv/db.json`, `score/maven/db.json`), sont
des copies figées des bases d'[OSV](https://osv.dev). Les Releases
précédentes, `osv-npm-2026-12-01` et `osv-maven-2026-12-02`, le sont aussi.
Des extraits de leurs avis sont versionnés dans des sorties d'`osv-scanner`
sous `tests/fixtures/`. Chaque avis garde la licence de sa source, d'après
<https://google.github.io/osv.dev/data/> (lu le 04/12). Les préfixes du
tableau sont ceux des avis des bases du 11/12, relevés le 12/12 dans leurs
archives : `GHSA`, `MAL`, `EEF` et `GSD` (un avis chacun pour ces deux
derniers) pour npm ; `GHSA` et `MAL` pour Maven.

| Avis | Source | Licence |
|---|---|---|
| `GHSA-…` | [GitHub Advisory Database](https://github.com/github/advisory-database) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `MAL-…` | [OpenSSF Malicious Packages](https://github.com/ossf/malicious-packages) | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| `EEF-…` (un avis, base npm) | [Erlang Ecosystem Foundation CNA](https://cna.erlef.org/data-licensing/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `GSD-…` (un avis, base npm) | Global Security Database | licence non établie |

## Gabarit `create-vite`

`tests/fixtures/tsc-vite-template/candidate/` copie le gabarit
`template-react-ts` de `create-vite` 9.4.0, plus les ajouts décrits par son
`PROVENANCE.md`. La licence de `create-vite` place les fichiers de ses
gabarits sous
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
([LICENSE](https://raw.githubusercontent.com/vitejs/vite/main/packages/create-vite/LICENSE)).
Les logos React et Vite qu'il contient restent soumis aux droits de leurs
titulaires ; leurs conditions de marque ne sont pas établies ici.

## Citations et sorties d'outils

Les courtes citations de conditions d'utilisation et de documentations
tierces (`docs/`) restent à leurs auteurs. Les libellés repris dans les
sorties d'outils (axe-core, Lighthouse, ESLint, TypeScript, `osv-scanner`,
API GitHub) restent sous les droits de leurs auteurs.
