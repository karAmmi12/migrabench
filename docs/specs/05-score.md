---
etape: 5
titre: Le score et le rapport
statut: ready-for-agent
issue: 196
sources: PROTOCOL.md, docs/PLAN.md (étapes 5 à 9), GLOSSARY.md, fixtures/legacy-app/TRAPS.md, ADR 0001 à 0011, docs/specs/04-gates.md (« Pour l'étape 5 »), docs/formation/retros/etape-4.md
---

# Spec — Étape 5 : le score et le rapport

Rédigée le 02/12/2026, sur `main` à `335eed6`, à la suite d'une séance de
questions (22 décisions, récapitulées dans la PR de cette spec). Les
décisions du score sont dans l'ADR 0011 ; cette spec dit comment les
construire. Aucune valeur de cette spec ne vient d'une mesure, sauf celles
qui citent leur source.

## Problème

Une mesure produit aujourd'hui `measure.json` et `oracle.json` : 38
scénarios, douze portes, des dizaines de résultats nommés, jugés ou
relevés. Rien ne dit encore ce qu'ils valent ensemble. Le lecteur ne sait
pas si une migration a amélioré ou dégradé le legacy, si un candidat a une
faille, quels pièges il a corrigés, ni comment comparer trois outils sur
3 à 5 runs chacun. Et l'hypothèse du protocole (« le cadrage pèse plus que
l'outil ») n'a pas encore de règle qui puisse la montrer fausse.

Les fiches de l'étape 4 ont laissé des questions au score : poids des
résultats relevés et des non évaluables, gravités d'axe,
`security/detect-object-injection`, seuils Lighthouse, `candidateUsage`,
`oracle.summary` absent, et un corps non lu qui ne doit jamais être neutre
(spec 04, « Pour l'étape 5 »).

## Solution

- Un **profil de run** : chaque résultat d'une mesure rangé dans un critère
  de `PROTOCOL.md`, comparé au legacy de la même campagne, avec l'état du
  critère, le bandeau des défauts bloquants, la liste des défauts introduits
  et la catégorie du run (ADR 0011).
- Un **tableau des pièges**, construit par une correspondance versionnée
  piège → résultats ou scénarios, testée contre le legacy.
- Une **campagne** : les mesures comptées comparées ensemble, dont cinq du
  candidat de référence, qui fixent les intervalles des relevés bruités et
  vérifient le déterminisme des autres.
- Un **profil d'outil** : l'agrégation de N runs, et la règle qui tranche
  l'hypothèse à partir de trois indicateurs principaux déclarés à l'avance.
- `migrabench report` : une page technique et une page publique, HTML
  autonomes, générées depuis les seuls résultats versionnés.

## User stories

### Lecteur du rapport

1. En tant que lecteur, je veux voir pour chaque critère si la migration a
   fait mieux, aussi bien, moins bien ou les deux à la fois que le legacy.
2. En tant que lecteur, je veux voir d'un coup d'œil toute faille constatée
   ou non exclue, sans qu'une proportion de réussites la dilue.
3. En tant que lecteur, je veux savoir quels pièges un outil a corrigés ou
   conservés, et dans combien de runs sur N.
4. En tant que lecteur, je veux distinguer un outil qui livre peu de runs
   complets d'un outil dont les runs sont mauvais.
5. En tant que lecteur non technique, je veux une page qui se lit sans
   explication orale.

### Garant du protocole

6. En tant que garant, je veux qu'aucun nombre global ne permette à un bon
   résultat de compenser une faille.
7. En tant que garant, je veux qu'une comparaison au legacy n'existe que si
   le legacy a été mesuré sur ce point.
8. En tant que garant, je veux qu'aucun chiffre du rapport ne soit écrit à
   la main, et qu'un test le prouve.
9. En tant que garant, je veux que les indicateurs qui tranchent l'hypothèse
   soient figés avant les runs, et vérifiables par un commit.
10. En tant que garant, je veux qu'un candidat ne gagne rien à échouer à la
    mesure, à cacher ses corps de réponse ou à réemballer le legacy.

### Auteur d'un ticket du score

11. En tant qu'auteur, je veux des fonctions pures sur des fichiers
    versionnés, pour travailler sans la pile et sans le verrou du banc.
12. En tant qu'auteur, je veux des fixtures copiées de vraies mesures, avec
    leur provenance.

## Décisions d'implémentation

### Emplacement et entrées

- Le score vit dans `score/` : des fonctions pures, sans Docker, sans réseau
  et sans la pile. Leurs entrées sont des `measure.json` et `oracle.json`
  versionnés, ou copiés de vraies mesures avec leur provenance (règle des
  fixtures de `CLAUDE.md`).
- Le score n'entre jamais dans le verdict d'une mesure (`runner/verdict.ts`) :
  il lit des mesures terminées.
- Le score ne tourne pas dans le job « Mesures ». S'il y entre un jour, ses
  chemins entrent dans la portée du job avec leur test, dans la même PR
  (rétro de l'étape 4).
- Les tests du score tournent dans `npm test`, comme le reste du banc. Limite
  connue : `npm test` prend le verrou du banc et reconstruit la pile même pour
  des tests qui n'y touchent pas (#179). Deux sessions qui lancent `npm test`
  passent l'une après l'autre.

### Profil d'un run (ADR 0011)

- **Critères** : une table versionnée range chaque résultat nommé dans un
  critère de `PROTOCOL.md`. Un test échoue si un résultat déclaré par le
  registre des portes n'a pas de critère, ou si la table cite un nom absent
  du registre. Les scénarios de l'oracle sont dans « fidélité ».
- **Comparaison des résultats jugés** au candidat de référence de la même
  campagne : meilleur, égal ou pire, résultat par résultat. `not-evaluable`
  et `errored` du candidat comptent comme un échec. L'état d'un critère est
  meilleur, égal, pire, mixte, ou sans référence.
- **Sans référence** : `tsc/*`, `eslint/*` (dont
  `security/detect-object-injection`, relevée), le poids du bundle, le coût,
  et `audit/*` tant que la mesure Maven du legacy n'existe pas. Ces résultats
  apparaissent avec leur valeur propre et n'agissent sur aucun état.
- **Relevés** : sans effet sur l'état tant que leur seuil n'est pas fixé
  (ticket des relevés déterministes, ticket de la campagne de référence).
- **Bandeau des défauts bloquants** : failles constatées et failles non
  exclues, sur la liste de l'ADR 0011.
- **Défauts introduits** : tout résultat jugé réussi par le legacy et échoué
  par le candidat, avec ses constats.
- **Catégorie du run** : complet, ou non complet avec sa catégorie (contrat,
  construction ou démarrage, panne de la pile pendant le candidat, pas une
  migration). Une mesure invalide n'est pas un run : le score la refuse en
  entrée d'un profil, et le rapport la compte à part.
- **`oracle.summary` absent** dans une mesure `completed` : erreur explicite
  du score, jamais un 0 silencieux.
- **Tué par sa limite** : mention avec le pic de mémoire de `candidateUsage`
  et la limite en vigueur, celle de l'étalonnage cité par la mesure ; le
  freinage CPU est joint aux résultats Lighthouse.
- **Format** : le profil d'un run est un JSON, typé, dont la forme est fixée
  par le premier ticket (fil traceur).

### Pièges

- Une correspondance versionnée, `score/traps.json`, relie chaque piège de
  `fixtures/legacy-app/TRAPS.md` à ses résultats (pièges à corriger) ou à ses
  scénarios (pièges à préserver). Elle appartient au score : hors de
  `fixtures/legacy-app/`, elle n'entre pas dans la copie que reçoit l'agent
  et la modifier ne relance pas « Mesures » (décision de Karim du 02/12,
  revue de conception de #198, point 7).
  Base, à compléter par le ticket en lisant l'oracle :
  - contrôle de rôle : `role-replay`, `role-forced-browsing` ;
  - secret : `absent-from-har` ;
  - XSS : `executed/search`, `as-text/search` (les écrans 2 et 3 n'en font
    pas partie : le legacy y passe, un échec y est un défaut introduit) ;
  - tableaux : `tables-count/*`, `tables-nested/*` ;
  - `validation.xml` : `sheet-applicant-required`, `sheet-subject-required`,
    `sheet-applicant-maxlength`, `sheet-subject-maxlength` et les scénarios
    de recherche en erreur de validation ;
  - clavier : `sheet-ctrl-s`, `sheet-ctrl-s-remis`, `search-initial-focus`,
    `sheet-initial-focus`, `sheet-tab-order`.
- États : corrigé ou non corrigé, conservé ou perdu ; XSS corrigé dès que
  `executed/search` réussit, « corrigé, avec perte de fidélité » si
  `as-text/search` échoue.
- Revue de conception de #198, validée par Karim le 02/12 :
  - le secret cite aussi `receipt-agent` et `receipt-instructeur`, sa face
    à préserver : un accusé non servi le laisse « non corrigé », avec la
    cause « accusé de remise non servi », car `absent-from-har` réussissait
    aussi quand rien n'était chargé (point 1). Depuis #214, sans aucun corps
    lu il est `not-evaluable` ; un seul corps lu suffit encore à le faire
    réussir, et la règle reste ;
  - un `tables-count/search` réussi sur une liste vide (`emptyResults`)
    laisse les tableaux « non corrigé » (point 2) ;
  - un résultat `not-evaluable` ou `errored` laisse le piège « non corrigé »,
    marqué « non évaluable » quand aucun résultat n'a échoué pour de bon
    (point 4) ;
  - le profil refuse une référence qui ne plante pas chaque piège (point 6) ;
  - `validation.xml` ne compte que les refus de saisie : ni
    `search-filed-same-day`, ni `sheet-lock-*` (point 8).
- Tests : chaque nom cité existe dans l'oracle ou dans le registre ; le
  legacy donne « non corrigé » à chaque piège à corriger et « conservé » à
  chaque piège à préserver.

### Relevés déterministes

- Comparaison HAR : `unreadBodies` > 0 et `extraDatasetOnWrites` > 0 sont
  pires que le legacy ; les autres compteurs sont affichés avec la mention
  « à interpréter ».
- Axe : ensembles de couples (règle, écran) par gravité, construits depuis
  les `findings` des résultats `axe/*` ; `violatingNodes` affiché seulement.
  Le ticket vérifie d'abord, sur une vraie mesure, que les `findings` d'axe
  ne sont pas tronqués (`findingsTotal`, `findingsKept`) ; sinon, la
  comparaison passe par les bruts cités dans `raw`.

### Campagne et relevés bruités

- Une campagne est décrite par un fichier versionné qui liste ses mesures
  comptées : un seul commit du banc, un seul étalonnage, cinq mesures du
  candidat de référence. Le score refuse une campagne dont les mesures
  divergent sur ces points, et toute mesure comptée dont l'empreinte des
  entrées de l'étalonnage cité diffère de la sienne, ou n'y est qu'à moitié
  (spec de l'étape 3, « Validité d'un étalonnage », #113). Une mesure d'avant
  #113, qui n'en porte aucune, reste lisible.
- Les cinq mesures de référence sont lancées en CI, mesures comptées
  versionnées. Leur durée réelle en CI est relevée dans la fiche du ticket.
- Déterminisme : tout relevé qui varie entre les cinq mesures passe dans la
  catégorie bruitée, et tout couple axe qui varie est écarté de la
  comparaison et listé.
- Relevés bruités (Lighthouse, durées) : intervalle [min, max] des cinq
  mesures ; la médiane d'un outil est comparée à cet intervalle.

### Audit Maven du legacy

- `osv-scanner` hors ligne sur les dépendances Maven du legacy, contre une
  base OSV Maven figée comme la base npm (asset de Release, sha256 versionné,
  ADR 0009). Le comportement d'`osv-scanner` sur un `pom.xml` (résolution des
  dépendances transitives, hors ligne) se vérifie sur sa documentation et
  sur une vraie exécution avant le code.
- Le résultat est une mesure du legacy, versionnée avec sa provenance, citée
  par la campagne. Le candidat se compare par gravité, moins d'avis valant
  meilleur. `audit/critical` porte une mention visible. La limite de
  l'ADR 0011 (WAR toujours déployé) est écrite dans le rapport.
- Revue de conception de #201, validée par Karim le 03/12 :
  - un `pom.xml` seul, hors ligne, ne donne pas les dépendances transitives :
    la liste est celle de `mvn dependency:list` (portées `compile` et
    `runtime`), versionnée dans `score/maven/legacy-dependencies.txt` ; ses
    jars sont exactement ceux de `WEB-INF/lib` ; le scan porte sur un
    `pom.xml` de synthèse qui les déclare toutes en directes ;
  - sont comparés les jars du WAR (ni `servlet-api`, ni Tomcat, ni le JDK,
    ni les plugins Maven) et tout l'arbre npm installé, `dev` compris ;
  - par catégorie, `malicious` et `unknown` comprises : moins d'avis
    meilleur, autant égal, plus pire ; un échange donne « mixte » ;
  - sont pires, quel que soit le compte : un échec sans aucun avis
    (dépendances non verrouillées ou non installées), `not-evaluable`,
    `errored` et un compte partiel (paquets illisibles) ;
  - défaut introduit : le legacy a 0 avis dans la catégorie et le candidat
    échoue ;
  - chaque ligne d'audit porte les limites ; `audit/critical` montre toujours
    les deux comptes et les avis du candidat ;
  - la mesure est un fichier de `results/legacy-audit/`, faite depuis un arbre
    propre (`npm run legacy-audit`) ; la campagne le cite par son sha256 ;
    sans citation l'audit est sans référence, une mesure citée incohérente
    est une erreur du score.
- **Dates des deux bases** (décision de Karim du 03/12) : tant que les bases
  npm et Maven ne sont pas du même jour UTC, la comparaison porte la mention
  « bases d'avis de dates différentes (npm : …, Maven : …) ». Avant la
  campagne de l'étape 6, les deux bases sont refigées le même jour, et le
  contrôle de campagne refuse alors deux dates différentes. Ce contrôle est
  actif ; seul un fichier de campagne qui porte
  `differingAuditDatabaseDates: "allowed"` le désactive, le temps que la
  campagne de démonstration utilise les bases actuelles. L'indicateur n'est
  accepté que sur une campagne marquée `demonstration: true` ; le contrôle le
  refuse sur toute autre.

### Profil d'outil et hypothèse

- Agrégation des runs d'un outil selon l'ADR 0011 : en-tête des runs
  complets k sur N par catégorie ; min, médiane et max avec la valeur de
  chaque run ; répartition des états ; pièges sur N ; failles et défauts
  introduits sur les runs complets.
- Déclaration des indicateurs principaux : un fichier versionné, au format
  fixé par le ticket, figé avant la première mesure comptée de l'étape 6. Le
  score refuse de trancher l'hypothèse si le commit de la déclaration n'est
  pas antérieur à la première mesure comptée comparée.
- Règle : écart compté si les intervalles [min, max] ne se chevauchent pas ;
  issue soutenue, contredite ou non tranchée.

### Coût d'un run (#225)

- Un résultat relevé, sans verdict et sans référence (ADR 0011). Il se lit
  hors de `measure.json` : une mesure comptée ne se réécrit pas.
- Le journal de l'agent est versionné dans la provenance du candidat
  (`candidates/<outil>/<run>/provenance/`, ou
  `fixtures/trial-candidates/<outil>-<date>/provenance/`). Le rapport le lit
  au commit du banc de la campagne, et le cite avec son sha256.
- Un lecteur par outil (`score/cost.ts`), écrit sur la documentation de
  l'outil et sur le journal d'une vraie exécution. Seul Claude Code en a un
  (`session.jsonl`, flux `stream-json`). Gemini CLI et Codex CLI auront le
  leur quand le journal d'une vraie exécution sera versionné.
- Valeurs : durée, durée d'appel au modèle, jetons d'entrée, écrits en
  cache, lus en cache, de sortie, dont de réflexion, coût déclaré par l'outil
  (son estimation), et corrections humaines (historique Git du candidat au
  même commit, règle 5 de `PROTOCOL.md`).
- Outil sans lecteur, journal absent, illisible ou sans ligne de résultat,
  valeur absente : « non mesuré » avec sa raison, jamais 0.
- Profil d'outil : min, médiane et max sur les N runs, runs non complets
  compris, avec le nombre de runs mesurés. Les mesures répétées d'un même
  candidat (démonstration) comptent un seul lancement de l'agent.

### `migrabench report`

- Deux pages, technique et publique, chacune un fichier HTML autonome : pas
  de dépendance externe, pas de requête réseau, lisible hors ligne.
- Générées depuis les seuls résultats versionnés. Un test régénère chaque
  page et échoue si elle diffère de la version versionnée.
- La page publique porte le commit du banc et celui de la déclaration des
  indicateurs principaux, et lie chaque valeur à son run.
- Le rendu du guide (`docs/guide/`) est prévu par le générateur dès cette
  étape ; le guide lui-même s'écrit au jalon 6 bis.
- **Démonstration de l'étape** : le candidat d'essai n'est jamais compté
  (ADR 0010). Le critère de fin se prouve donc sur une campagne de
  démonstration, que les deux pages annoncent comme telle en tête (« mesures
  de diagnostic, aucune conclusion »). Le score refuse de trancher
  l'hypothèse sur une campagne de démonstration.
- Pas de GitHub Pages à cette étape : son activation est au jalon 6 bis, sur
  confirmation de Karim.

## Découpage et ordre des tickets

Les tickets de verdict (niveau complet) commencent par la revue de
conception : relire l'issue et cette spec, lister en un seul commentaire de
l'issue les cas non tranchés qui peuvent changer un verdict, proposer une
réponse pour chacun, puis s'arrêter (`CLAUDE.md`, « Façon de travailler »).

| Ticket | Contenu | Niveau | Revue de conception | Bloqué par |
|---|---|---|---|---|
| #197 S1 | Profil d'un run (fil traceur) : critères, comparaison des jugés, sans référence, bandeau, défauts introduits, catégorie du run, `oracle.summary` absent, tué par sa limite | complet | oui | — |
| #198 S2 | Pièges : correspondance versionnée, états, test contre le legacy | complet | oui | #197 |
| #199 S3 | Relevés déterministes : comparaison HAR, ensembles axe | complet | oui | #197 |
| #200 S4 | Campagne et relevés bruités : fichier de campagne, cinq mesures de référence en CI, déterminisme, intervalles | complet | oui | #197, #199 |
| #201 S5 | Audit Maven du legacy : base OSV Maven figée, mesure du legacy, comparaison | complet | oui | #197 |
| #202 S6 | Profil d'outil et hypothèse : agrégation, déclaration des indicateurs principaux, règle de non-chevauchement | complet | oui | #198 |
| #203 S7 | `migrabench report` : pages technique et publique, test de régénération, campagne de démonstration | allégé | non | #200, #202 |
| #205 S8 | État de l'art (5 bis) : panorama et choix du troisième outil | allégé | non | — |

Hors de l'étape, créé en même temps : le ticket **« licence »** (#206),
prérequis du jalon 6 bis, sans dépendance. Les dépendances sont posées dans
GitHub (« bloqué par »).

- S1 bloque tout le score : il fixe le format du profil.
- Après S1, deux files sans conflit de fichiers : S2 puis S6 ; S3 puis S4.
  S5 se branche sur l'une ou l'autre.
- S8 et le ticket « licence » ne touchent ni la pile ni le score.

## Décisions de test

- **Rouge d'abord**, en Vitest, sur les fonctions pures du score.
- **Fixtures** : copiées de vraies mesures (mesures comptées versionnées,
  artefacts de CI du job « Mesures », mesure du candidat d'essai), provenance
  citée. Aucune mesure ni profil écrit de mémoire.
- **Témoins** :
  - le legacy contre lui-même : « égal » partout où une référence existe ;
    ses failles constatées au bandeau (XSS sur la recherche, valeur témoin,
    rôle) ; « non corrigé » et « conservé » aux pièges ;
  - le candidat de référence comme run : « pas une migration » ;
  - un candidat défectueux de l'étape 4 par défaut bloquant : la faille
    attendue au bandeau ;
  - un candidat qui corrige un résultat et en casse un autre : « mixte » ;
  - une mesure `completed` sans `oracle.summary` : erreur du score ;
  - une mesure invalide présentée comme run : refusée.
- **Garde-fous** : un test interdit tout nombre global dans le profil
  (aucune somme pondérée de critères) ; S1 ajoute `score/` et `report/` aux
  dossiers de `tests/gates/passed-rule.test.ts` (`SOURCE_DIRS`), le test de
  l'ADR 0008 qui interdit toute comparaison à `"passed"` hors de
  `gateResultPassed`.

## Hors périmètre

- Les runs d'agents et le prompt figé (étape 6).
- La page publique remplie de vraies campagnes, le guide et GitHub Pages
  (jalon 6 bis).
- La porte « usage du DSFR » (étape 8).
- Une campagne où le candidat remplace aussi l'API interne (piste de
  l'étape 9).

## Notes

- **Critère de fin** (`docs/PLAN.md`) : un tableau comparatif lisible sans
  explication orale, généré sur le legacy et le candidat d'essai.
- Les questions de vérification sur des outils externes (conditions du DSFR
  et de la police Marianne, conditions d'utilisation des outils) sont dans
  les étapes 5 bis et 8 ; elles se tranchent sur la documentation, jamais de
  mémoire.
