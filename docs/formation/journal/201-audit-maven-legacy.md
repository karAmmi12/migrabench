# #201 · Étape 5 · S5. Audit Maven du legacy

## Objectif

Le score ne compare un critère au legacy que là où le legacy a été mesuré
(ADR 0011). L'audit des dépendances d'un candidat était donc « sans
référence » : le legacy n'a pas de paquet npm. Ce ticket mesure les
dépendances Maven du legacy sur une base OSV Maven figée, versionne cette
mesure, la fait citer par la campagne, et compare l'audit d'un candidat à
elle, gravité par gravité.

## Notions à connaître

- **Mode hors ligne d'`osv-scanner`** : le scanner lit une copie locale de la
  base, rangée sous `osv-scalibr/<écosystème>/all.zip`, sans réseau.
  Documentation de la version épinglée :
  [`offline-mode.md`](https://github.com/google/osv-scanner/blob/v2.7.1/docs/offline-mode.md).
- **Résolution transitive d'un `pom.xml`** : `osv-scanner` retrouve les
  dépendances des dépendances d'un `pom.xml`, sauf en mode hors ligne
  (« It is also disabled in the offline mode »). Documentation de la version
  épinglée,
  [`supported_languages_and_lockfiles.md`](https://github.com/google/osv-scanner/blob/v2.7.1/docs/supported_languages_and_lockfiles.md).
- **Portées Maven** : `compile` et `runtime` finissent dans le WAR,
  `provided` (ici `servlet-api`) est fournie par le serveur. Guide officiel,
  [« Dependency Scope »](https://maven.apache.org/guides/introduction/introduction-to-dependency-mechanism.html#Dependency_Scope).
- **`mvn dependency:list`** : la liste des dépendances résolues, directes et
  transitives, filtrable par portée (`includeScope`). Documentation officielle
  du plugin (version courante du site, pas forcément celle de l'image de
  construction),
  [`dependency:list`](https://maven.apache.org/plugins/maven-dependency-plugin/list-mojo.html).
- **Exports de la base OSV** : une archive `all.zip` par écosystème.
  Documentation officielle, [« Data »](https://google.github.io/osv.dev/data/).

## Ce qui a été construit

- La Release `osv-maven-2026-12-02` : la base OSV Maven figée (10 582 037
  octets, sha256 `33b7dee6…c4d192afc`), décrite par `score/maven/db.json`.
  Sa date est le plus grand champ `modified` de ses 7 275 avis, la règle de la
  base npm.
- `score/maven/legacy-dependencies.txt` : les 12 dépendances `compile` et
  `runtime` du legacy, écrites par `npm run legacy-audit -- --list`.
- `scripts/legacy-audit-run.ts` : les deux lancements. Une étape ajoutée au
  Dockerfile du legacy donne la liste de Maven et les jars du WAR de la même
  construction ; `osv-scanner` lit un `pom.xml` de synthèse, sans réseau.
- `scripts/legacy-audit.ts` (`npm run legacy-audit`) : la mesure, depuis un
  arbre propre.
- `score/legacy-audit.ts` : fonctions pures. Lecture de la liste, accord avec
  les jars, `pom.xml` de synthèse, lecture du scan, et `checkLegacyAudit`, qui
  recalcule les avis et les comptes depuis `run.json`.
- `score/audit-comparison.ts` : la comparaison d'un résultat d'audit au
  legacy, les limites portées par chaque ligne et la mention des dates.
- `score/campaign-file.ts` : la campagne cite la mesure par son sha256,
  refuse une mesure d'un autre `pom.xml` et deux bases de dates différentes,
  sauf indicateur explicite. `score/profile.ts` passe à `run-profile/5`.
- `results/legacy-audit/20261203T101054Z-e2af654/` : la mesure
  (`legacy-audit.json`, `pom.xml` de synthèse, `run.json`), citée par
  `results/campaigns/20261203-25755f0-reference.json`.
- `shared/frozen-asset.ts`, `scripts/osv-db.ts` : `npm run osv-db`
  télécharge et vérifie les deux bases ; la clé du cache de CI porte les deux
  empreintes.
- `tests/score/legacy-audit-stack.test.ts` : relance le scan sur la vraie pile
  et exige les avis de la mesure versionnée.
- `tests/fixtures/probe201-7bccdfa/` : les sorties réelles de la sonde.
- `GLOSSARY.md` (« Audit du legacy »), `PROTOCOL.md`, spec 05 et plan de
  l'étape 6 : les règles et les limites.

## Les choix faits et pourquoi

La revue de conception (14 cas) est publiée dans l'issue. Karim a validé les
cas 1 à 10 et 12 à 14, et décidé autrement le cas 11.

- **La liste vient de `mvn dependency:list`, pas du `pom.xml`** (cas 1). La
  sonde : le `pom.xml` du legacy lu hors ligne donne 4 paquets et 4 avis, les
  12 jars déclarés en directes en donnent 12 et 7. Écartés : la résolution par
  deps.dev à chaque mesure (réseau, non reproductible) et la lecture des jars
  (5 des 12 n'ont pas de `pom.properties`).
- **Les seuls jars du WAR, contre tout l'arbre npm installé** (cas 2 et 3).
  Écarté : ignorer les dépendances `dev`, un drapeau que le candidat pose
  lui-même alors qu'un front empaqueté les embarque souvent.
- **Un compte n'est comparé que s'il est entier** (cas 6 et 7). La porte rend
  `failed` avec 0 avis quand les dépendances ne sont pas verrouillées : comparé
  au nombre, ce candidat aurait été « meilleur ». Sont « pire » : échec sans
  avis, `not-evaluable`, `errored`, paquets illisibles.
- **Cas 11, décision de Karim : figer la base Maven maintenant, sans refiger la
  base npm.** La comparaison porte la mention des deux dates, et le contrôle de
  campagne refuse deux dates différentes sauf
  `differingAuditDatabaseDates: "allowed"`. Écarté (ma proposition) : refiger
  les deux bases dans ce ticket.
- **Décidé seul : l'indicateur est un champ du fichier de campagne**, pas une
  constante du code. Le contrôle est actif pour toute nouvelle campagne, et la
  dérogation se lit dans le fichier versionné.
- **Décidé seul : l'empreinte du `pom.xml` au commit de la campagne est une
  entrée de `checkCampaign`.** Le score n'appelle pas Git ; l'appelant lit le
  fichier, le score le rapproche de la mesure.
- **Décidé seul : aucun changement sous `gates/`.** La comparaison réutilise
  `readOsvRun`, et le téléchargement vérifié de la base Maven vit dans
  `shared/frozen-asset.ts`, qui recopie la règle de `gates/osv-db.ts`. Écarté :
  généraliser ce module, ce qui relançait le job « Mesures » pour un
  rangement.
- **Décidé seul : la commande de mesure ne prend pas le verrou du banc.** Elle
  ne touche pas à la pile.

## Difficultés rencontrées

- **Base absente.** Sur la vraie exécution avec un dossier de base vide,
  `osv-scanner` annonce les 12 paquets trouvés puis s'arrête avec le code 127.
  La mesure exige la ligne « Loaded Maven local db », et le test sur la pile
  garde ce témoin.
- **Un test en polluait un autre.** La variante « no database date » vidait la
  date d'un objet partagé par les fixtures, et le test suivant échouait pour
  une autre raison que la sienne. Corrigé : chaque fixture copie la base.
- **Mesure d'un autre legacy acceptée** (revue de spec). `checkLegacyAudit` ne
  contrôlait ni `legacyPom`, ni `dependencyList`, ni `scanner` ; la fixture
  portait une empreinte quelconque et passait. Corrigé : les trois champs sont
  contrôlés, et `checkCampaign` refuse une mesure dont le `pom.xml` n'est pas
  celui du commit de la campagne.
- **Date de la base crue sur parole** (revue de spec). Une mesure ancienne à
  date réécrite passait le contrôle strict des dates et la CI. Corrigé : un
  test compare la base et l'image du scanner de **chaque** mesure versionnée
  aux fichiers de son commit.
- **Liste vide acceptée** (revue de spec, remarque). Le contrôle acceptait une
  mesure sans dépendance. Corrigé : refusée.
- **Empreinte de la base absente du profil, mot manquant au glossaire** (revue
  des normes). L'ADR 0009 demande l'empreinte et la date. Corrigé :
  `reference.legacyAudit.databaseSha256`, et « Audit du legacy » dans
  `GLOSSARY.md`.

## Leçons

- Vérifier un outil sur sa documentation **et** sur une vraie exécution avant
  la conception : la phrase sur le mode hors ligne et la sonde (4 avis contre
  7) ont changé la source de la liste.
- Un champ de provenance que le contrôle ne lit pas ne prouve rien. Chaque
  champ déclaré par une mesure doit être recalculé ou rapproché d'une source
  qu'elle n'écrit pas (revue de spec).
- Une fixture qui met une valeur quelconque dans un champ montre que ce champ
  n'est pas contrôlé.

## Vérifier soi-même

Observé à `55e843d`, arbre propre.

```sh
npm run osv-db
```

Les deux bases présentes ou téléchargées : `osv-npm-2026-12-01` et
`osv-maven-2026-12-02` (sha256 `33b7dee6…c4d192afc`).

```sh
shasum -a 256 results/legacy-audit/20261203T101054Z-e2af654/legacy-audit.json
```

`788a246276b7a3990812e1c4af08e9deaae60561f19f2a917aba20cf374c887a`, l'empreinte
citée par la campagne. La mesure : commit `e2af654`, arbre `clean`, 12
paquets, 7 avis `high` (3 sur `commons-beanutils` 1.8.0, 4 sur `struts-core`
1.3.10), 0 dans les cinq autres catégories.

```sh
npm test -- tests/score/legacy-audit.test.ts tests/score/audit-comparison.test.ts tests/score/campaign-file.test.ts tests/score/versioned-legacy-audit.test.ts tests/score/versioned-campaign.test.ts
```

`Test Files 5 passed (5)`, `Tests 83 passed (83)`.

```sh
npm test -- tests/score/legacy-audit-stack.test.ts
```

`Tests 3 passed (3)` : les jars de l'image du legacy, le scan relancé, et le
témoin sans base.

`npm test` : `Test Files 141 passed (141)`, `Tests 1920 passed (1920)`.

## Pour aller plus loin

- Étape 6 : refiger les bases npm et Maven le même jour, remesurer le legacy,
  et écrire la campagne sans `differingAuditDatabaseDates` (`docs/PLAN.md`).
  Rien dans le code n'interdit l'indicateur à cette campagne.
- Limites écrites dans `PROTOCOL.md` : code recopié, script d'un CDN ou paquet
  renommé hors registre ne comptent pas ; le WAR du legacy reste déployé
  (ADR 0003).
- Quand le compte d'un candidat n'est pas comparé, la ligne `audit/critical`
  porte `candidateAdvisories: null` ; au-delà de 50 constats, les identifiants montrés
  sont tronqués (`candidateFindingsTotal` le dit).
- Au prochain changement sous `gates/`, fusionner `shared/frozen-asset.ts` et
  `gates/osv-db.ts`.
