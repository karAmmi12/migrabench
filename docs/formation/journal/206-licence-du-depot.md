# #206 · Licence du dépôt, avant le jalon 6 bis

## Objectif

Le dépôt était public et sans licence : personne n'avait le droit de réutiliser
le banc ni sa documentation. Le jalon 6 bis (page publique et guide) demande
une licence, après un inventaire des dépendances, des contenus tiers et des
conditions des fournisseurs de modèles sur la propriété des sorties.

## Notions à connaître

- **MIT** : licence logicielle permissive, qui demande de garder la notice de
  droits et le texte de permission dans les copies. —
  [Open Source Initiative : MIT](https://opensource.org/license/mit)
- **CC BY 4.0** : licence de contenu qui demande l'attribution et un renvoi à
  la licence ; elle ne concède ni brevets ni marques. —
  [Texte juridique](https://creativecommons.org/licenses/by/4.0/legalcode.en)
- **CC et logiciel** : Creative Commons déconseille ses licences pour le
  logiciel et les admet pour la documentation. —
  [FAQ Creative Commons](https://creativecommons.org/faq/#can-i-apply-a-creative-commons-license-to-software)
- **MPL-2.0 et « Larger Work »** : un ensemble qui contient du code sous MPL
  dans des fichiers séparés peut être distribué sous d'autres conditions, le
  code MPL gardant les siennes. —
  [MPL 2.0, § 3.3](https://www.mozilla.org/en-US/MPL/2.0/)
- **Licences des avis OSV** : la base réunit des sources qui ont chacune leur
  licence. — [OSV : Data sources](https://google.github.io/osv.dev/data/)

## Ce qui a été construit

- `LICENSE` : MIT, pour le code.
- `LICENSE-CC-BY-4.0.txt` : texte juridique de CC BY 4.0, tel que téléchargé
  de creativecommons.org.
- `LICENSING.md` : quel contenu suit quelle licence, l'attribution demandée,
  et la réserve sur les sorties d'agents IA.
- `THIRD_PARTY_NOTICES.md` : code compilé tiers présent dans des HAR de test,
  avis OSV, gabarit `create-vite`, citations et sorties d'outils.
- `README.md` : section « Licence ».
- Hors dépôt : l'inventaire en commentaire de l'issue #206, et un paragraphe
  de licences ajouté aux notes des deux Releases OSV.

## Les choix faits et pourquoi

- **MIT pour le code, CC BY 4.0 pour la documentation** (choix de Karim),
  plutôt qu'Apache-2.0 ou MIT partout : sa préférence écrite dans l'issue ;
  l'inventaire n'a relevé aucune incompatibilité des dépendances `npm`, qui ne
  sont pas redistribuées.
- **`results/` et `site/` sous CC BY 4.0** (choix de Karim), plutôt que la
  licence du code ou CC0 : réutilisables avec attribution, comme la
  documentation.
- **Candidat d'essai sous MIT avec une réserve** (choix de Karim), plutôt
  qu'exclu : la licence n'est accordée que dans la mesure des droits détenus,
  la cession d'Anthropic valant « if any ».
- **Notices et notes des Releases corrigées toutes deux** (choix de Karim) :
  les archives n'ont pas été touchées, leur empreinte fixe la base utilisée
  par les mesures.
- **Les extraits de code de la documentation sous MIT** : CC déconseille ses
  licences pour le logiciel.
- **Frontière documentaire par chemin** : `docs/` et les `.md` hors de
  `fixtures/` et `tests/`. Un classement fichier par fichier se périmerait.
- **Pas de champ `license` dans `package.json`** : ce fichier est une entrée de
  l'étalonnage (`docs/specs/03-candidate-runner.md`, « Validité d'un
  étalonnage »), et le paquet est privé.
- **Textes des licences téléchargés**, pas retapés : `MIT.txt` de
  `spdx/license-list-data` et `legalcode.txt` de creativecommons.org.

## Difficultés rencontrées

- La page FSL de `fsl.software` a répondu avec un contenu vide au sous-agent
  de lecture. Le texte a été lu dans `node_modules/sentry/LICENSE.md`.
- Un premier comptage des avis OSV par source n'avait lu que l'archive Maven
  (7273 `GHSA`, 2 `MAL`). L'archive npm a été comptée à part.
- L'inventaire posté ne nommait que React dans le bundle des HAR. Avant
  d'écrire les notices, relecture des dépendances du candidat d'essai et du
  bundle : `react-dom` importe `scheduler`, dont le nom n'apparaît pas dans le
  code minifié, et le bundle porte le code `modulepreload` de Vite. Les
  notices couvrent React, React DOM, Scheduler et Vite.

## Leçons

- Un bundle minifié peut ne garder aucune notice : chercher `@license` et
  `Copyright` dans les corps des HAR n'a rien trouvé, alors que le code de
  React y était. L'inventaire des dépendances d'un `package-lock.json` ne voit
  pas le code tiers recopié dans une fixture.
- Un contrôle de contenu tiers part de la liste de ce qui est redistribué
  (fixtures, Releases, pages), pas seulement des dépendances : les deux
  manques d'attribution relevés étaient là.

## Vérifier soi-même

```sh
shasum -a 256 LICENSE-CC-BY-4.0.txt
```

Observé au commit `fcbe109` :
`9ba9550ad48438d0836ddab3da480b3b69ffa0aac7b7878b5a0039e7ab429411`, la même
empreinte que le fichier téléchargé.

```sh
gh release view osv-npm-2026-12-01 --json assets -q '.assets[].digest'
```

Observé après la modification des notes :
`sha256:efab081f39cb8edb905ba7a95a72f77b29537c4b257f0000b673e663595774c1`,
l'empreinte de `gates/tools/osv/db.json`.

```sh
npm ls sentry
```

Observé : `sentry@0.50.0` sous `lighthouse` → `@sentry/node` →
`@sentry/bundler-plugins`.

## Pour aller plus loin

- #238 (phase C) : relire les conditions des fournisseurs relevées ici avant
  les runs.
- Publication de GitHub Pages (spec de l'étape 6) : les conditions des trois
  fournisseurs sont relues à la date de publication.
- Limites : licence de l'avis `GSD` et conditions de marque des logos React et
  Vite non établies ; jars Maven et images Docker non examinés.
