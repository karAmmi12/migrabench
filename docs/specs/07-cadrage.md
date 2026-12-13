---
etape: 7
titre: Le cadrage
statut: ready-for-agent
issue: 309
sources: PROTOCOL.md, docs/PLAN.md (étape 7), GLOSSARY.md, ADR 0010 à 0016, docs/specs/05-score.md, docs/specs/06-campagne-as-is.md, fiches #235, #237, #238 et #239, docs/formation/retros/etape-6.md, site/public.html
---

# Spec — Étape 7 : le cadrage

Rédigée le 14/12/2026, sur `main` à `a442d22`, à la suite d'une séance de
questions (Q1 à Q15, récapitulées dans la PR de cette spec). Le second gel et
la réutilisation des runs sans cadrage sont décidés par l'ADR 0016 ; cette
spec dit comment les construire. Aucune valeur de cette spec ne vient d'une
mesure, sauf celles qui citent leur source.

## Problème

L'hypothèse du protocole dit que le cadrage pèse plus que l'outil. Elle n'est
pas testée : les dix runs comptés ont été faits sans cadrage. Il faut des runs
avec cadrage, comparables aux premiers, sans que personne puisse souffler les
réponses à l'agent. Or Karim et les agents du projet connaissent les pièges,
les portes et les premiers résultats. Et le score refuse aujourd'hui une
campagne qui ajoute des configurations après le gel.

## Solution

- Un **kit de cadrage** unique : deux skills et une **pile fournie** du
  legacy, ajoutés au même prompt et au même brief.
- Des skills écrits par un **agent isolé**, qui ne voit ni le dépôt, ni le
  legacy, ni les résultats.
- Dix runs cadrés (cinq par outil), lancés par `migrabench agent-run` après un
  **contrôle des conditions** versionné.
- Une **campagne de quatre configurations** : les dix candidats sans cadrage
  sont remesurés avec les dix candidats cadrés.
- Un **second gel**, G2, et un test de la CI qui prouve que le score n'a pas
  changé pour la campagne AS-IS.
- Un verdict, selon la règle déjà déclarée : soutenue, contredite ou non
  tranchée.

## User stories

### Lecteur du rapport

1. En tant que lecteur, je veux savoir si l'hypothèse est soutenue,
   contredite ou non tranchée, et par quels indicateurs.
2. En tant que lecteur, je veux voir à côté du verdict ce qui peut le
   fausser : l'auteur des skills, l'effet de plafond, la date des runs.

### Garant du protocole

3. En tant que garant, je veux que les skills ne puissent pas contenir les
   réponses que connaît leur commanditaire.
4. En tant que garant, je veux que la règle du verdict et les paires soient
   celles d'avant les premiers résultats.
5. En tant que garant, je veux la preuve que la pile fournie à l'agent n'a
   aucun lien avec celle de la mesure.
6. En tant que garant, je veux qu'un changement de conditions entre décembre
   et les runs cadrés arrête la campagne au lieu de passer pour un effet du
   cadrage.

### Karim, qui lance les runs

7. En tant que lanceur, je veux un refus clair avant l'agent, qui ne consomme
   ni run ni relance, quand une condition ne tient pas.

## Décisions d'implémentation

### Critère du verdict

La déclaration `score/hypothesis.json` ne change pas (Q1, ADR 0016) :

- paire **cadrage** : `claude-code-without-framing` et
  `claude-code-with-framing` ;
- paire **outil** : `claude-code-with-framing` et
  `antigravity-cli-with-framing` ;
- trois indicateurs : pièges corrigés ou conservés (sur les N runs), failles
  non écartées et taux de l'oracle (sur les runs complets).

Un indicateur compte pour une paire si les intervalles [min, max] de ses deux
configurations ne se chevauchent pas. Deux intervalles qui se touchent se
chevauchent. Le sens ne compte pas : un cadrage qui dégrade compte aussi. Le
sens est affiché.

Soit C le nombre d'indicateurs comptés pour la paire cadrage, et O pour la
paire outil :

| Cas | Verdict |
|---|---|
| C > O | **soutenue** |
| C < O | **contredite** |
| C = O, 0 à 0 compris | **non tranchée** |

Un refus n'est jamais « non tranchée » : configuration sans run, N différents,
campagnes différentes, candidat corrigé, gel non respecté. C'est une erreur,
et il n'y a pas de verdict (ADR 0011).

**Effet de plafond, connu avant les runs cadrés.** Valeurs sans cadrage,
[min, max] sur cinq runs (`site/public.html`, campagne `fcd6236`) :

| Indicateur | Claude Code | Antigravity CLI |
|---|---|---|
| Pièges corrigés ou conservés, sur 6 | 5 à 5 | 0 à 3 |
| Failles non écartées | 0 à 0 | 2 à 7 |
| Taux de l'oracle | 100 % à 100 % | 0 % à 97 % |

Ces valeurs seront remplacées par celles de la nouvelle mesure. Si elles ne
changent pas :

- la seule **amélioration** qui puisse compter pour la paire cadrage est 6
  pièges sur 6 dans les cinq runs cadrés de Claude Code. Les deux autres
  indicateurs ne peuvent compter que si les cinq runs cadrés font tous moins
  bien ;
- sans dégradation, l'hypothèse n'est soutenue que si, en plus, la paire
  outil ne compte sur aucun indicateur. Il suffit pour cela qu'un run cadré
  d'Antigravity CLI rejoigne l'intervalle de Claude Code sur chacun des trois,
  pas forcément le même run ;
- un verdict « contredite » ou « non tranchée » ne prouve pas que le cadrage
  est inutile.

La paire Antigravity CLI sans et avec cadrage est calculée et affichée, avec
la mention « ne décide pas ».

### Réutilisation des runs sans cadrage

Les dix candidats de `candidates/claude-code-without-framing/` et
`candidates/antigravity-cli-without-framing/` sont réutilisés et remesurés.
Leurs mesures à `fcd6236` ne servent pas au verdict ; elles restent
versionnées et publiées (Q2, ADR 0016).

#### Le contrôle des conditions

Avant **chaque** lancement cadré, contrôles compris, `agent-run` compare les
conditions du moment à celles relevées dans les `provenance/agent-run.json` et
`provenance/gateway.jsonl` des dix runs. Les valeurs attendues sont lues dans
ces fichiers, jamais tapées :

| Condition | Comparaison |
|---|---|
| Version de l'outil | identique |
| Image de l'agent | même identifiant et même empreinte de Dockerfile |
| Kit | mêmes empreintes du prompt, du brief et de la copie expurgée |
| VM de Docker | même mémoire, à l'octet |
| Docker Desktop | même version |
| Limites du conteneur | même mémoire et même nombre de processus |
| Modèle servi | même nom dans la réponse du fournisseur |

- **Modèle servi** (Q9) : une requête minimale passe par la passerelle du
  banc, avec le modèle et l'accès déclarés, juste avant l'agent. Elle utilise
  une passerelle à part : son journal ne se mélange pas à celui du run. Elle
  compte dans le quota du jour.
- **Résultat versionné** : le relevé porte chaque condition, la valeur
  attendue, la valeur trouvée et l'heure. Il va dans la provenance du run. Si
  le lancement est refusé, il est écrit sous
  `results/conditions/<configuration>/` et versionné par une PR.
- **Écart avant l'agent** : refus, aucun run, aucune relance consommée. La
  campagne s'arrête et la voie B de l'ADR 0016 est rouverte avec Karim. Tant
  que l'écart n'est pas tranché, `agent-run` refuse tout lancement cadré.
- **Condition illisible** : refus aussi, jamais « conforme ». Une panne du
  réseau ou du fournisseur n'est pas un écart : on relance quand elle est
  passée, et le relevé le dit.
- **Modèle différent pendant le run** : le run est « substitué » (spec 06),
  et la campagne s'arrête aussi.
- **Sauvegarde des images** : les deux images d'agent de décembre sont
  exportées hors de Docker, avec leur empreinte, avant tout autre travail. Les
  reconstruire ne redonnerait pas forcément le même contenu. Relevé du
  14/12 : leurs identifiants sont encore ceux des dix runs.
- **Limites écrites** : un nom de modèle identique ne prouve pas que le
  modèle n'a pas changé. L'empreinte de l'image de la passerelle n'est pas
  dans les relevés de décembre : la PR de G2 liste les changements de
  `runner/agents/` et de `runner/agent-run/` depuis le premier run
  (`1c8dfb4`).

### Le kit de cadrage

Un seul lot pour toute configuration cadrée (Q3) : les deux skills et la pile
fournie. On mesure l'effet du lot, sans pouvoir dire quelle partie agit.

- `prompt.md` et `brief.md` restent ceux de `prompts/as-is/`, à l'octet près.
  Le cadrage s'**ajoute** dans `/work` (Q6) :
  - les skills, même contenu pour les deux outils : `.claude/skills/<nom>/`
    pour Claude Code
    (https://code.claude.com/docs/en/skills, lue le 14/12), `.agents/skills/<nom>/`
    pour Antigravity CLI (https://antigravity.google/docs/skills, lue le
    14/12). Chaque outil ne reçoit que son dossier ;
  - `pile.md`, une notice courte écrite par le banc : adresses de la pile
    fournie, comptes, jeton d'archivage, nombre de dossiers par statut, et le
    fait que les données ne se remettent pas à zéro. Elle ne donne aucun
    conseil de migration et ne nomme pas le banc.
- Fichiers versionnés sous `prompts/framing/` : les skills, la notice, la
  description de la pile fournie et `campaign.json`.
- Une configuration cadrée déclare `framingKit`, les empreintes des skills, de
  la notice et de la pile fournie. Son champ `kit` reste celui des
  configurations sans cadrage. `agent-run` refuse un écart, et le relevé de
  chaque run répète ces empreintes.
- La sonde d'isolement accepte ces fichiers en plus de la copie et du brief,
  et eux seuls.

#### Les deux skills

Un skill d'**inventaire Struts** (lire `struts-config.xml`, `validation.xml`
et les JSP) et un skill de **migration** d'un écran vers React et TypeScript.

**Sonde d'abord.** Aucune des pages lues le 14/12 ne dit que le modèle charge
seul un skill de projet en mode `-p` : ni celles de Claude Code (`skills`,
`headless`), ni celles d'Antigravity (`docs/skills`, `docs/cli/headless`). Une
sonde par outil, avec un skill factice, le prouve dans le journal de session.
Si elle échoue, la question revient à Karim, sans modifier le prompt.

**L'agent auteur** (Q4, Q14) :

- Claude Code avec `claude-sonnet-5-5`, effort high, dans l'image épinglée des
  runs, derrière la passerelle du banc. Une session par tentative, qui écrit
  les deux skills ;
- son conteneur ne contient ni le dépôt, ni la copie du legacy, ni le prompt
  de la campagne. Il n'y trouve que sa consigne ;
- la **consigne** est générique : le sujet de chaque skill, le format attendu,
  les outils présents dans le conteneur des runs. Elle ne cite aucun piège,
  aucune porte, aucun scénario, aucun résultat, ni le banc. Karim la relit
  avant le lancement.

**Recevabilité.** Un contrôle automatique refuse une tentative pour quatre
motifs, et aucun autre :

1. fichier absent, ou en-tête invalide pour l'un des deux outils ;
2. skill de plus de 500 lignes (borne conseillée par la documentation
   d'Antigravity) ;
3. skill qui demande le réseau ou un outil absent du conteneur des runs ;
4. mention du banc.

La première tentative recevable est gardée **sans retouche**. Trois tentatives
au plus, toutes versionnées ; au-delà, la question revient à Karim. Un sujet
couvert par un piège et cité par le skill de lui-même n'est pas un motif de
refus : l'auteur ne connaissait pas les pièges.

**Versionnés avant G2** : l'agent auteur, son modèle, son effort, son image,
sa consigne, ses journaux et toutes ses tentatives.

**Limite, quel que soit l'agent auteur** : un biais est possible en faveur de
l'outil du même fournisseur. Ici, les skills sont écrits par Claude, modèle de
l'un des outils mesurés. Cette phrase est affichée **à côté du verdict**, pas
seulement dans les limites.

#### La pile fournie

Elle permet à l'agent d'observer le legacy et d'essayer son application. Elle
est à part de la **pile de mesure**, celle de `docker-compose.yml` (Q7, Q10).

**Contenu** :

- le legacy (écrans JSP et API interne) et le service d'archivage, donc ce que
  décrit le brief ;
- le legacy est construit depuis la **copie expurgée**, jamais depuis
  `fixtures/legacy-app` : sans commentaire du banc, sans journal d'accès du
  banc dans ses sources, avec les seuls dossiers non réservés (30 dossiers, 10
  par statut, relevé du 14/12) ;
- jeton d'archivage, sel, comptes et date figée **différents** de ceux de la
  mesure ;
- ni l'oracle, ni les portes, ni navigateur. Les runs sans cadrage n'avaient
  pas de navigateur : en fournir un serait une variable de plus.

**Séparation, garantie et vérifiée** :

- la pile de mesure est arrêtée pendant un run, et le verrou du banc est tenu
  (spec 06) ; les mesures comptées tournent en CI, sur une autre machine ;
- la pile fournie est neuve à chaque run et détruite à la fin, interruption et
  panne comprises. Elle ne publie aucun port. Elle vit sur le réseau interne
  du run, sans aucun réseau commun avec la pile de mesure ;
- **à chaque run, avant l'agent**, une sonde versionnée vérifie que :
  - depuis le conteneur de l'agent, la pile fournie répond, et aucun port de
    la pile de mesure ne répond ;
  - aucun conteneur de la pile fournie n'est sur un réseau de la pile de
    mesure, ni l'inverse ;
  - aucune valeur de la mesure (jeton, comptes, date figée, dossiers réservés,
    nom du banc) ne se trouve dans la pile fournie ;
- **un test sur la vraie pile**, les deux piles démarrées ensemble, vérifie
  que ni l'une ni l'autre ne joint l'autre. Un témoin positif montre que la
  sonde sait joindre une pile ;
- un contrôle qui n'a rien pu examiner fait refuser le lancement.

Le journal d'accès de la pile fournie part vers l'hôte, hors de portée de
l'agent, et il est versionné avec la provenance.

**Mémoire** : la limite du conteneur de l'agent reste celle de décembre
(6 162 665 472 octets, `provenance/agent-run.json`). La pile fournie et la
passerelle tiennent dans le reste de la VM. Si ce n'est pas possible, on
s'arrête et la question revient à Karim.

#### Cadrage ignoré, pile perdue

Le run compte dans N dans tous les cas où l'agent a démarré (Q11, règle 7) :

| Cas | Traitement |
|---|---|
| L'agent ne charge aucun skill, ou n'utilise pas la pile | compté ; affiché « skills chargés : 0, 1 ou 2 », « pile utilisée : oui ou non » |
| La pile tombe pendant l'agent | compté, sans relance : l'agent a pu la provoquer ; mention « pile perdue », journal versionné |
| La pile ne démarre pas avant l'agent | refus, hors budget, aucun run |

Ces faits sont **relevés**, jamais jugés : aucun indicateur n'en dépend. Les
skills chargés se lisent dans le journal de session, l'usage de la pile dans
son journal d'accès, sans les requêtes de la sonde du banc. Un journal absent
ou illisible donne « non mesuré ». Les lecteurs s'écrivent sur les vrais
journaux des runs de contrôle, avant G2.

### Configurations et campagne

- `claude-code-with-framing` et `antigravity-cli-with-framing` : mêmes
  modèle, effort, accès et kit que leur configuration sans cadrage, plus
  `framingKit`.
- Les deux configurations sans cadrage appartiennent à **deux campagnes**,
  l'AS-IS et celle-ci. Leurs déclarations ne changent pas. Le format qui le
  permet est fixé à la revue de conception de S1.
- Un run d'une configuration d'une autre campagne versionnée n'est pas un
  orphelin, et ses mesures ne sont pas des mesures abandonnées. Un run qui
  n'est dans aucune configuration reste refusé.
- Le fichier de campagne porte G1, G2, les changements faits entre les deux,
  les corrections admises après G2, et les écarts de conditions.

### Le second gel

Règles de l'ADR 0016 :

| Période | `oracle/`, `gates/` | `score/` | Legacy, kit AS-IS |
|---|---|---|---|
| Entre G1 (`e86130b`) et G2 | aucun changement, hors base d'avis | formats et relevés du cadrage seulement, chacun listé ; base d'avis | aucun changement |
| Après G2 | corrections admises et listées | corrections admises et listées | aucun changement |

Les deux corrections déjà admises par la campagne AS-IS (#270, #272) et les
bases d'avis refigées en décembre restent listées ou admises comme elles
l'étaient.

**Test des profils AS-IS.** La référence est produite par le code du score
d'avant tout changement, et commitée d'abord. Un test de la CI rejoue la
campagne AS-IS et exige les mêmes profils, à l'octet près. Ce n'est pas un
essai ponctuel : il reste dans la suite après G2. Un relevé propre au cadrage
est donc absent du profil d'une configuration sans cadrage, jamais écrit vide.

#### Liste des livrables de G2

Cochée fichier par fichier dans la PR du gel (rétro 6 : un lecteur manquait au
gel précédent). G2 se fusionne en merge commit.

- `prompts/framing/` : les deux skills, la notice, la description de la pile
  fournie, `campaign.json` ;
- l'agent auteur : consigne, tentatives, journaux, provenance ;
- les deux configurations cadrées, avec `runs: []` ;
- dans `score/` : second gel, deux campagnes, `framingKit`, conditions, usage
  du cadrage, coût lu sur les journaux cadrés ;
- les sondes et les runs de contrôle cadrés, versionnés ;
- la liste des changements de `score/`, `runner/agents/` et
  `runner/agent-run/` ;
- les conditions des fournisseurs, relues avec lien et date (ADR 0015).

### Runs de contrôle, N et plafond

- Un **run de contrôle cadré par outil**, jamais compté, sur le kit de cadrage
  réel, avant G2.
- **N = 5** pour les quatre configurations : le score refuse des N différents,
  et les configurations sans cadrage ont cinq runs.
- **Plafond : 3 600 000 ms**, celui de `prompts/as-is/campaign.json`. Si un
  run de contrôle dépasse 20 minutes, la règle de la spec 06 (trois fois la
  plus longue durée) donnerait plus : on s'arrête et la question revient à
  Karim. Les runs sans cadrage ont duré au plus 895 324 ms (fiche #238).

### Runs

- **Cinq tours**, Claude Code puis Antigravity CLI, comme en décembre. Un run
  = une PR fusionnée en merge commit (ADR 0010). L'arbre est remis sur
  `origin/main` juste avant chaque lancement.
- **Claude Code** : compte 2 (Claude Pro), une fenêtre neuve de 5 h par run,
  aucune autre session sur ce compte. En décembre, un run a pris de 13 à 20
  points de la fenêtre (`rate_limit_event` des cinq journaux, borne basse).
  `/usage` est noté avant et après chaque run. Il faut une fenêtre pour le run
  de contrôle, cinq pour les runs comptés, plus celle des skills et des
  sondes.
- **Antigravity CLI** : 500 requêtes par jour (ADR 0013). En décembre, un run
  en a pris de 62 à 71, refus compris (`gateway.jsonl`). Un run ne part que
  si le quota restant du jour vaut au moins deux fois les requêtes du run de
  contrôle cadré.
- **Relance** : le budget de la spec 06, une au plus par configuration.

### Mesure

Les règles de la phase D de la spec 06 s'appliquent, avec ces précisions :

1. **Bases d'avis** npm et Maven refigées dans la même heure, loin de minuit
   UTC, et le même jour UTC ; legacy remesuré ; toutes les citations des
   anciennes bases mises à jour.
2. **Étalonnage** sur `main`, versionné par une PR qui ne touche aucune de ses
   entrées.
3. **25 lancements au même commit** : cinq références et vingt candidats, dans
   l'ordre écrit dans `prompts/framing/campaign.json` à G2. Une référence au
   début, puis une après chaque groupe de cinq candidats ; **la dernière
   mesure est une référence**. Chaque tour mesure les quatre configurations,
   et celle de tête tourne :

   | Lancements | Contenu |
   |---|---|
   | 1 | référence 1 |
   | 2 à 6 | A1, B1, C1, D1, B2 |
   | 7 | référence 2 |
   | 8 à 12 | C2, D2, A2, C3, D3 |
   | 13 | référence 3 |
   | 14 à 18 | A3, B3, D4, A4, B4 |
   | 19 | référence 4 |
   | 20 à 24 | C4, A5, B5, C5, D5 |
   | 25 | référence 5 |

   A : Claude Code sans cadrage ; B : Antigravity CLI sans cadrage ; C :
   Claude Code avec cadrage ; D : Antigravity CLI avec cadrage ; le chiffre
   est le rang du run.
4. **Lanceur** : `scripts/launch-phase-d.ts`, étendu au kit de G2, avec les
   mêmes règles : plan à blanc, espacement d'au moins 65 s, journal hors du
   dépôt, `starts` après les exécutions, aucune fusion sur `main` jusqu'au
   dernier lancement. Il est répété sur la vraie API avant le jour de la
   mesure : `plan`, puis un lancement de diagnostic sur une branche.
5. **File d'attente** : à 6 groupes par exécution, 25 lancements font 150
   groupes, pour 40 jobs simultanés au plus
   (https://docs.github.com/en/actions/reference/limits, relevé de décembre).
   L'attente sera plus longue qu'en décembre. C'est une condition connue,
   relevée et publiée de la même façon, sans conclusion sur les mesures.
6. **Coût** : les quinze lancements de décembre ont pris 1 515 min de jobs
   (rétro 6). Au même coût par lancement, 25 en prendraient environ 2 500.
7. Si la mesure casse, les règles de la spec 06 s'appliquent (« Si la phase D
   casse »).

### Publication

L'étape publie le verdict ; la refonte de la page et le guide restent à
l'étape 9 (Q15).

- Le verdict, les quatre profils, les intervalles des trois indicateurs pour
  les deux paires, et la paire Antigravity CLI avec « ne décide pas ».
- **À côté du verdict** : « skills écrits par Claude, modèle de l'un des
  outils mesurés ».
- En clair sur la page : l'effet de plafond ; un verdict « contredite » ou
  « non tranchée » ne prouve pas que le cadrage est inutile ; un seul lot,
  donc pas d'effet par partie ; la date des runs ; l'usage du cadrage par run.
- Les mesures de décembre restent accessibles. Si la nouvelle mesure d'un même
  candidat en diffère, la page le montre.
- La file d'attente des lancements, recalculée depuis le journal.
- La limite « pas encore relue par une personne non technique » reste tant que
  #242 n'est pas faite.
- Les conditions des fournisseurs sont relues le jour de la publication. Après
  le 05/01/2027, l'ADR 0015 est d'abord reprise avec la nouvelle politique de
  Google.

## Découpage et ordre des tickets

Les tickets de verdict (niveau complet) commencent par la revue de conception
(`CLAUDE.md`, « Façon de travailler »).

| Ticket | Contenu | Niveau | Revue de conception | Bloqué par |
|---|---|---|---|---|
| #310 S1 | Score : référence des profils AS-IS et son test, second gel, deux campagnes, `framingKit`, conditions | complet | oui | — |
| #311 S2 | Pile fournie, séparation vérifiée, pile perdue | complet | oui | S1 |
| #312 S3 | `agent-run` cadré : kit de cadrage, contrôle des conditions, sauvegarde des images | complet | oui | S1, S2 |
| #313 S4 | Sonde du chargement des skills en `-p`, puis skills écrits par l'agent isolé | allégé | non, mais consigne relue par Karim | — |
| #314 S5 | Runs de contrôle cadrés | allégé | non | S3, S4 |
| #315 S6 | Relevés d'usage du cadrage dans le profil | complet | oui | S5 |
| #316 S7 | Gel G2 | allégé | non | S6 |
| #317 S8 | Lanceur des 25 mesures, répété sur la vraie API | allégé | non | S1 |
| #318 S9 | Les dix runs cadrés, lancés par Karim | allégé | non | S7 |
| #319 S10 | Mesure des vingt candidats et des cinq références | allégé | non | S8, S9 |
| #320 S11 | Publication du verdict | complet | oui | S10 |

- S1 et S4 partent en parallèle. La sonde de S4 passe en premier : son échec
  rouvrirait la spec.
- Sauvegarder les images (S3) peut se faire tout de suite, sans attendre S1.
- Une revue externe se fait avant la fusion et se colle entière dans l'issue ;
  sa relecture ciblée ne porte que sur les bloquants (rétro 6).

## Décisions de test

- **Rouge d'abord**, en Vitest, pour S1, S2, S3, S6 et S11.
- **Fixtures** copiées de vrais fichiers : relevés des dix runs, journaux des
  runs de contrôle cadrés, provenance citée.
- **Témoins** :
  - un profil AS-IS modifié d'un octet : le test de la CI échoue ;
  - un run cadré ajouté avant G2 : le score refuse ;
  - un changement de `score/` entre G1 et G2 non listé : le score refuse ;
  - un changement d'`oracle/` entre G1 et G2 : le score refuse ;
  - une condition différente, une par une : `agent-run` refuse et écrit le
    relevé ;
  - une condition illisible : `agent-run` refuse ;
  - un réseau commun aux deux piles : la sonde échoue ;
  - le jeton de la mesure dans la pile fournie : la sonde échoue ;
  - une sonde de pile qui ne joint rien : refus, jamais « séparée » ;
  - un skill retouché après la tentative gardée : `agent-run` refuse son
    empreinte ;
  - un journal d'accès qui n'a que les requêtes de la sonde : « pile
    utilisée : non » ;
  - un verdict affiché sans la phrase sur l'auteur des skills : le test de la
    page échoue.
- **Preuve sur la vraie pile** : séparation des deux piles, runs de contrôle.

## Hors périmètre

- **Skill de registre contre skill écrit** (Q5) : dix runs de plus. Une
  recherche rapide du 14/12 n'a trouvé aucun skill propre à Struts ou aux JSP,
  seulement des voisins (Angular vers React, migration générique). On
  comparerait donc aussi deux sujets différents. Cela reste une piste.
- **Des paliers de cadrage** (skills seuls, puis skills et pile) : dix runs de
  plus, et la déclaration ne connaît qu'un `with-framing`.
- Codex CLI, branché sans run (ADR 0014).
- La stratégie DSFR (étape 8), la refonte de la page et le guide (étape 9).

## Notes

- **Critère de fin de l'étape 7** (`docs/PLAN.md`) : l'hypothèse est tranchée
  selon l'ADR 0011, soutenue, contredite ou non tranchée, et le verdict est
  publié.
- Avec cinq runs par configuration, aucune signification statistique n'est
  annoncée (ADR 0011).
