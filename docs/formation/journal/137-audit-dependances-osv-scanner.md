# #137 · Étape 4 · Audit des dépendances (osv-scanner hors ligne)

## Objectif

Un candidat qui livre des dépendances vulnérables doit le voir dans son
résultat. Mais `npm audit` interroge la base du jour : deux mesures du même
candidat à une semaine d'écart pourraient différer (règle 1 de
`PROTOCOL.md`, ADR 0009). Ce ticket ajoute la porte `audit` : osv-scanner,
épinglé, sans réseau, sur le `package-lock.json` du dossier remis, contre une
copie figée de la base OSV de l'écosystème npm, publiée comme asset de
Release du dépôt et vérifiée par son sha256.

## Notions à connaître

- **OSV et son format** : une base ouverte d'avis de sécurité. Chaque avis a
  un `id` (`GHSA-…`, `MAL-…`, `EEF-…`), des `aliases`, un tableau
  `severity[]` de vecteurs CVSS, et un champ libre `database_specific`, où
  les avis GitHub mettent leur gravité (`CRITICAL`, `HIGH`, `MODERATE`,
  `LOW`). — [OSV Schema](https://ossf.github.io/osv-schema/)
- **Mode hors ligne d'osv-scanner** : `--offline` lit la base dans
  `<dossier>/osv-scalibr/<écosystème>/all.zip`, le dossier étant désigné par
  `OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY`, et n'envoie rien sur le réseau. —
  [offline-mode.md, v2.7.1](https://github.com/google/osv-scanner/blob/v2.7.1/docs/offline-mode.md)
- **`osv-scanner.toml`** : un fichier placé à côté du lock, qui peut ignorer
  des avis (`IgnoredVulns`) ou des paquets (`PackageOverrides`). Un candidat
  pourrait s'en servir pour masquer ses avis. —
  [configuration.md, v2.7.1](https://github.com/google/osv-scanner/blob/v2.7.1/docs/configuration.md)
- **Note CVSS** : un score de 0 à 10 se range en note par le barème CVSS
  3.0 ; osv-scanner le fait dans `CalculateRating`, et range un score nul
  (`NONE`) en `Unknown`. —
  [severity.go, v2.7.1](https://github.com/google/osv-scanner/blob/v2.7.1/internal/utility/severity/severity.go)
  (source de l'outil, la référence du test différentiel)
- **Décompte de l'outil** : sous son tableau, osv-scanner imprime un total
  par note, un avis par groupe d'alias et par paquet (nom et version). —
  [output_result.go, v2.7.1](https://github.com/google/osv-scanner/blob/v2.7.1/internal/output/output_result.go)
  (source de l'outil)

Liens ouverts le 2026-12-01 (`curl -L`) : chacun répond `200`.

## Ce qui a été construit

- **`gates/audit.ts`** : la porte, dans le groupe des portes qui ne lisent
  que des fichiers, après `tsc`.
  - `prepareAudit` vérifie la base (taille et sha256) et tire l'image
    d'osv-scanner si elle manque ; un échec est `tool-missing`,
    `before-candidate`.
  - `runOsvScanner` copie le seul lock dans un dossier temporaire et lance
    l'image épinglée par empreinte, `--network none`, sous l'utilisateur et
    avec les limites de la construction.
  - `readOsvRun`, fonction pure, lit la sortie JSON et rend les paquets et
    les avis, chacun avec sa gravité et l'origine de celle-ci.
  - `auditResults` rend six résultats jugés : `audit/malicious`,
    `audit/critical`, `audit/high`, `audit/moderate`, `audit/low`,
    `audit/unknown`.
  - `unlockedResults` juge un `package.json` lu sans lock.
  - `readInstalledTree` lit l'arbre installé par l'étape `fetch`, et
    `synthesizedLock` en écrit le lock qu'osv-scanner lit.
- **`gates/osv-db.ts`** et **`scripts/osv-db.ts`** (`npm run osv-db`) :
  téléchargement de l'asset, vérification, rangement sous
  `.osv-db/osv-scalibr/npm/all.zip` (ou `MB_OSV_DB_DIR`).
- **`gates/tools/osv/db.json`** : la Release, l'URL, la source, la taille,
  le sha256 et la date de la base.
- **Release `osv-npm-2026-12-01`** du dépôt, avec `all.zip` pour asset.
- **Tests** : `tests/gates/audit.test.ts` (lecture des vraies sorties),
  `tests/gates/osv-db.test.ts` (serveur HTTP local),
  `tests/gates/audit-stack.test.ts` (vrai osv-scanner, vraie base).
- **Fixtures** : `tests/fixtures/probe137-c05681b/` (vraies sorties, avec
  `PROVENANCE.md`), `tests/fixtures/audit-corpus/` (un lock écrit pour
  toucher les trois origines de gravité et un paquet malveillant),
  `tests/fixtures/audit-candidates/` (un candidat avec `osv-scanner.toml`,
  les quatre contournements de la revue séparée, un sans dépendance ni lock,
  un qui déclare des dépendances sans lock, un sans `package.json`).
- **CI** : les jobs `tests` et `measures` restaurent la base du cache
  (clé `osv-npm-<sha256>`), lancent `npm run osv-db`, et sauvent la base au
  premier passage. `scripts/measure-cases.ts` attend l'audit `passed` sur
  les candidats du banc, dont les locks n'ont aucune dépendance.

## Les choix faits et pourquoi

- **Source de la base** : le `all.zip` npm du bucket public d'OSV,
  téléchargé une fois et publié tel quel en Release, plutôt que d'interroger
  le bucket à chaque mesure : le bucket est réécrit en continu
  (`Last-Modified` à 14:33:43Z, huit minutes avant la sonde).
- **Date de la base** (décision de Karim) : le plus grand `modified` de ses
  avis (`2026-12-01T14:30:11.404309689Z`), recalculable sur l'asset seul,
  plutôt que l'en-tête `Last-Modified` du téléchargement, que rien dans le
  fichier ne permet de retrouver.
- **Traçabilité** (décision de Karim) : `environment.gateTools` (comme le
  veut la spec) et, en plus, la base citée par son empreinte dans `raw` de
  chaque résultat, ce que demande l'ADR 0009 (« citée par son empreinte et
  sa date dans chaque résultat »). L'option « `gateTools` seulement » est
  écartée.
- **`examined` = nombre de locks lus** (décision de Karim), plutôt que le
  nombre de paquets de la spec : le lock du candidat de référence n'a aucune
  dépendance, et le ticket exige qu'il soit évalué. Même règle que le poids
  du bundle (#176).
- **Paquets malveillants à part** (décision de Karim, après l'ouverture de
  la PR) : un avis `MAL-` va dans `audit/malicious`, qui échoue quel que
  soit le reste, plutôt que dans `audit/unknown` comme le voulait la
  première version (un paquet malveillant n'a ni gravité ni vecteur).
- **Dépendances non verrouillées** (décision de Karim, après l'ouverture de
  la PR) : un `package.json` qui déclare des dépendances sans lock échoue,
  au lieu d'être `not-evaluable` : sinon, ne pas livrer son lock suffirait
  à échapper à l'audit. `not-evaluable` reste au candidat sans
  `package.json`. Le contrat du candidat refuse déjà ce cas avant la
  construction : c'est une défense en profondeur.
- **L'arbre installé, pas le lock remis** (décision de Karim, après la revue
  séparée) : la porte lit `<rawDir>/fetch/node_modules`, installé par
  `npm ci --ignore-scripts` sans code du candidat, et juge le nom et la
  version du `package.json` de chaque paquet installé. L'option « rapiécer
  le lock » (lire `npm-shrinkwrap.json`, vérifier les URL, lire les
  dépendances locales) est écartée : un contrôle par contournement connu,
  sans garantie pour le suivant.
- **Image officielle épinglée par empreinte** plutôt qu'un binaire posé dans
  l'image d'exécution : rien à construire ni à vérifier de plus, et l'image
  tourne sans souci sous un utilisateur non root (test sur la vraie pile).
- **Copier le seul lock** plutôt que monter le dossier remis : un
  `osv-scanner.toml` du candidat n'est ainsi jamais lu, sans dépendre d'une
  option de l'outil.
- **Gravité** : la plus haute `database_specific.severity` du groupe, puis
  le score CVSS que l'outil a déjà calculé (`max_severity`), plutôt que de
  recalculer un score CVSS v3 ou v4 à partir des vecteurs dans le banc.

## Difficultés rencontrées

- **Spec et ticket en désaccord sur le candidat de référence.** Symptôme :
  sur son lock, osv-scanner répond « found 0 packages » et « No package
  sources found », code 128, sans sortie JSON. Cause : avec `examined` = les
  paquets, la référence serait `not-evaluable`, ce que le ticket interdit.
  Résolution : question à Karim, `examined` devient le nombre de locks lus,
  et le code 128 avec « found 0 packages » se lit comme zéro paquet.
- **Le repli CVSS introuvable dans la vraie base.** Symptôme : le corpus
  devait toucher un avis sans gravité GitHub mais avec un vecteur
  (`EEF-CVE-2026-56812` sur `phoenix`), mais la sortie le groupe avec
  `GHSA-63mc-hw7g-86rr`, qui a la gravité MODERATE. Cause : sur la base du
  01/12, le seul avis de ce genre a un alias GitHub ; les autres avis sans
  gravité (225 126 `MAL-`) n'ont pas de vecteur non plus. Résolution : le
  repli est testé sur une copie de la vraie sortie dont on retire ce seul
  champ, et le fait est écrit dans la spec.
- **Gravité GitHub et vecteur CVSS divergent.** Symptôme : la première
  comparaison sur la sonde trouve `GHSA-62hf-57xw-28j9` MODERATE pour GitHub
  et 7.5 (high) par son score. Cause : `max_severity` prend le plus haut
  score des vecteurs (v3 ici). Résolution : la gravité GitHub passe d'abord,
  comme le dit la spec ; le test différentiel compare donc le décompte de
  l'outil au classement par le seul score, et un test unitaire garde cet
  écart.
- **Champ `score` oublié dans un test.** Symptôme : un test vert attendu
  échoue, l'avis lu a un champ `score` de plus. Cause : le test avait été
  écrit avant que `Advisory` garde le score pour le test différentiel.
  Résolution : le score réel (`9.8`) est ajouté à l'attendu.
- **Noms des résultats pris par le témoin de la copie expurgée.**
  Symptôme : après l'ouverture de la PR, `tests/legacy-copy/legacy-copy-real.test.ts`
  échoue sur `InternalApiServlet.java` et `UnknownDossierException.java` :
  `expected [ 'unknown' ] to deeply equal []`. Cause : le témoin de 1a
  cherche en mots entiers les noms des résultats du registre, et le
  résultat s'appelait `unknown`, un mot du legacy. Je n'avais lancé que les
  tests de `tests/gates/`. Résolution : les résultats s'appellent
  `audit/<gravité>`, comme la spec les écrit, test rouge d'abord.
- **Types des flux web.** Symptôme : `npm run typecheck` refuse
  `Readable.fromWeb(response.body)` (`ReadableStream` du DOM et de Node).
  Résolution : conversion explicite vers le type de `node:stream/web`.

- **Revue séparée de Gemini, bloquant 1 : `npm-shrinkwrap.json`.** Un
  `package-lock.json` sans paquet et un `npm-shrinkwrap.json`, que `npm ci`
  préfère, installaient `minimist@1.2.5` (critique) et passaient les six
  résultats. Correction : la porte juge l'arbre installé ; test sur la vraie
  pile (`shrinkwrap/`).
- **Revue séparée, bloquant 2 : dépendances locales `file:`.** osv-scanner
  2.7.1 n'associe aucun avis à un paquet `source=LOCAL` : `atez@1.0.0`
  (malveillant) et `minimist@1.2.5` en `file:vendor/…` passaient. Correction :
  le lock de synthèse résout chaque paquet sur le registre public ; test
  `local-file/`.
- **Revue séparée, bloquant 3 : version ou nom falsifiés dans le lock.**
  `npm ci` installe l'archive de `resolved` sans comparer son `package.json`
  au lock ; osv-scanner jugeait le nom et la version déclarés. Correction :
  nom et version lus dans le paquet installé ; tests `forged-version/` et
  `forged-name/`.
- **Revue séparée, bloquant 4 : lock vide.** Un `package-lock.json` sans
  paquet (`{}`) rendait six `passed`, le `package.json` n'étant plus lu.
  Correction : rien d'installé alors que des dépendances sont déclarées
  donne six `failed`.
- **Revue séparée, point 5 : `MB_OSV_DB_DIR` relatif.** Docker prenait
  `.osv-db` pour un volume nommé vide : la préparation passait, l'examen
  plantait au compte du candidat. Correction : chemin rendu absolu, vide
  ignoré, test rouge d'abord.
- **Revue séparée, point 6 : `docker pull` pendant la mesure.** Aucun
  workflow ne tirait l'image d'osv-scanner. Correction : étape de CI
  « Téléchargement de l'image d'osv-scanner » (`npm run osv-db`
  `--print-image`).
- **Revue séparée, point 7 : plus de test qui fasse échouer
  `audit/unknown`.** Correction : un test sur une copie de la sortie réelle,
  privée de la gravité GitHub et du score d'un avis de `lodash`. Il passait
  dès son écriture : le comportement existait, seul le test manquait.
- **Arbre installé du candidat d'essai : 166 paquets, pas 210.** Le premier
  test sur la vraie pile attendait les 210 paquets du lock. npm n'installe
  pas les paquets optionnels des autres plateformes (binaires natifs) :
  limite écrite dans la spec.

## Leçons

- Un critère d'acceptation se vérifie sur la vraie sortie avant de coder :
  ici, le lock du candidat de référence a montré, dès la sonde, que la
  spec et le ticket se contredisaient.
- Le test différentiel d'un compteur ne compare que ce que l'outil calcule
  lui-même : osv-scanner classe par score CVSS, pas par la gravité GitHub.
  On compare donc la même règle, et l'écart voulu est testé à part
  (`GHSA-62hf-57xw-28j9`).
- Une branche du code que la vraie base n'atteint pas (le repli CVSS) se
  dit dans la spec et se teste sur une copie modifiée d'un seul champ,
  plutôt que sur une sortie inventée.
- Un nom de porte ou de résultat entre dans le témoin de la copie expurgée :
  avant la PR, lancer aussi `tests/legacy-copy/`, pas seulement les tests de
  la porte. Le témoin a pris `unknown` après l'ouverture de la PR.
- Un audit juge ce qui est installé, jamais ce qui est déclaré : les quatre
  bloquants de la revue venaient de la même confiance dans le lock remis.
  Le dossier `fetch` de la construction, installé sans code du candidat,
  était déjà là.
- Un témoin dit qu'un leurre est réel : le test vérifie que l'outil, lancé
  sur le dossier, applique bien l'`osv-scanner.toml` du candidat (36 avis au
  lieu de 38) avant de montrer que la porte garde les deux avis.

## Vérifier soi-même

```sh
npm run osv-db
```

Attendu (seconde fois, base déjà là) : `Already present: osv-npm-2026-12-01
(2026-12-01T14:30:11.404309689Z, sha256 efab081f…5774c1) at
…/.osv-db/osv-scalibr/npm/all.zip`. La première fois : `Downloaded: …`, en
8 s environ.

```sh
npm test -- tests/gates/audit.test.ts tests/gates/osv-db.test.ts
```

Attendu : `Test Files  2 passed (2)`, `Tests  17 passed (17)`.

```sh
npm test -- tests/gates/audit-stack.test.ts
```

Attendu (Docker, base téléchargée) : `Test Files  1 passed (1)`,
`Tests  7 passed (7)`, environ 36 s.

Ces trois sorties ont été relevées au commit `6d6536d`, arbre propre.

## Pour aller plus loin

- #138 : l'analyse statique (ESLint), l'autre porte d'analyse de l'ADR 0009.
- ADR 0009 : changer de base est un acte délibéré, une nouvelle Release
  `osv-npm-<date>` et un commit qui change `gates/tools/osv/db.json`.
- Limite connue : seul le `package-lock.json` de la racine est lu ; un
  `npm-shrinkwrap.json` ou un lock d'un autre gestionnaire ne l'est pas.
- #100 : l'étalonnage du délai de la porte sous la charge de la mesure.
