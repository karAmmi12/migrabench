---
etape: 7
titre: Le cadrage
statut: ready-for-agent
issue: 309
sources: PROTOCOL.md, docs/PLAN.md (étape 7), GLOSSARY.md, ADR 0010 à 0016, docs/specs/05-score.md, docs/specs/06-campagne-as-is.md, fiches #235, #237, #238 et #239, docs/formation/retros/etape-6.md, site/public.html
---

# Spec — Étape 7 : le cadrage

Rédigée le 14/12/2026, sur `main` à `a442d22`, à la suite d'une séance de
questions (Q1 à Q15, récapitulées dans la PR de cette spec), puis corrigée le
même jour après une relecture externe de la PR #322. Modifiée le 15/12 après
la revue de conception de #312 (deux ajouts datés, « Le contrôle des
conditions »). Le second gel et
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
- Un **second gel**, G2, et trois protections du verdict, en place avant le
  premier changement du score.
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

**Configuration sans run complet (k = 0).** Rappel de l'ADR 0011, inchangé :
un run non complet vaut 0 piège, sur les N runs. Les deux autres indicateurs
n'ont pas de valeur : ils sont « non évaluables », et aucun écart n'est compté
sur eux pour une paire qui inclut cette configuration. Aucun k minimal n'est
exigé. Un verdict peut donc reposer sur le seul indicateur des pièges.

**Affiché à côté du verdict**, pour chaque paire et chaque indicateur :

- k sur N pour les deux configurations ;
- les deux intervalles, ou « non évaluable » ;
- si l'écart compte, et son sens : **amélioration** ou **dégradation**. Pour la
  paire cadrage, le sens est celui du passage de sans à avec cadrage ; pour la
  paire outil, la page nomme l'outil qui fait mieux.

Un verdict « soutenue » obtenu par des dégradations le dit dans la même phrase.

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
conditions du moment à celles des runs sans cadrage **du même outil**.

**Valeurs attendues.** Elles sont lues dans `provenance/agent-run.json` et
`provenance/gateway.jsonl` des cinq runs de l'outil, jamais tapées. Les cinq
doivent être identiques entre eux sur chaque condition, sinon refus. Relevé du
14/12 : ils le sont, pour les deux outils.

| Condition | Comparaison |
|---|---|
| Version de l'outil | identique |
| Image de l'agent | même identifiant et même empreinte de Dockerfile |
| Kit | mêmes empreintes du prompt, du brief et de la copie expurgée |
| Modèle, effort, accès | identiques, offre comprise |
| Plafond (`ceilingMs`) | identique, pour un run compté ; un run de contrôle garde la borne de sécurité de la spec 06 |
| Règles de la passerelle | ligne 1 de `gateway.jsonl`, `rules` identiques |
| Limites du conteneur | même mémoire et même nombre de processus |
| VM de Docker | même mémoire, à l'octet, et même nombre de processeurs (NCPU) |
| Docker Desktop | même version |
| Modèle servi | même `served` dans la réponse du fournisseur |
| Niveau de service | même `service_tier` (`serviceTier` chez Google) |

- **NCPU** : les relevés de décembre ne le portent pas. Aucune valeur attendue
  ne peut donc en être lue. La valeur de référence est relevée avant le premier
  run de contrôle cadré, puis figée dans `prompts/framing/campaign.json`
  (14 au relevé du 14/12). Limite écrite : rien ne prouve qu'elle était la même
  en décembre.
- **Modèle servi et niveau de service** (Q9) : juste avant l'agent, **l'outil
  épinglé envoie lui-même** un prompt minimal. Même image, mêmes options, même
  effort et même environnement que le run, dans un conteneur à part, sans la
  copie ni le kit de cadrage. Le prompt est versionné et figé à G2. Une
  passerelle à part, aux mêmes règles, relève `served` et le niveau de service :
  son journal ne se mélange pas à celui du run. Le banc n'écrit aucune requête
  au modèle lui-même : le jeton de l'abonnement ne sert qu'aux requêtes de
  Claude Code, relayées comme pendant un run (ADR 0015, décision 10). Les
  requêtes de ce prompt comptent dans le quota du jour et dans la fenêtre de
  5 h.
- **Registre npm** : il n'est pas figé, et ne l'était pas en décembre. C'est
  une limite datée, pas une condition. Les versions résolues sont relevées dans
  le `package-lock.json` de chacun des vingt candidats, et publiées avec la date
  du run. Un fichier absent donne « non mesuré ».

**Trois issues, et trois seulement** :

| Issue | Cas | Suite |
|---|---|---|
| **Conforme** | toutes les conditions lues et identiques | le run part |
| **Écart** | changement constaté de l'outil, de l'image, du modèle servi, du kit, de la VM, de Docker Desktop, des règles de la passerelle ou d'un champ déclaré | refus ; la voie A (réutiliser les runs) est **fermée pour cette campagne**, et la voie B de l'ADR 0016 est rouverte avec Karim |
| **Non vérifiée** | aucune valeur à comparer : réponse 429 (quota atteint) ou 401 (jeton expiré), erreur de réseau, d'entrée-sortie ou HTTP 5xx, valeur absente ou d'une forme inattendue ; ou niveau de service différent | refus versionné, **sans fermer la voie A** ; on relance quand la cause est levée |

- Les limites du conteneur suivent la VM, et le plafond, le modèle, l'effort et
  l'accès sont des champs déclarés : leur changement est un écart.
- Une erreur de réseau, d'entrée-sortie ou HTTP 5xx a trois essais au plus,
  espacés de 60 s et tous relevés. Une réponse 429 ou 401 n'est pas réessayée.
- Un écart ne se lève pas : remettre la condition en état et relancer n'est pas
  permis. Dès qu'un écart est relevé, `agent-run` refuse tout lancement cadré.
- Une condition non vérifiée n'est jamais conforme. Après G2, aucun lecteur ne
  se retouche pour lever un refus.
- **Ajout du 15/12** (revue de conception de #312, cas 4, décision de Karim) :
  une requête du prompt minimal **refusée par la passerelle** (modèle ou champ
  non déclaré) est aussi « non vérifiée ». Le relevé écrit le motif du refus.
  `agent-run` s'arrête, et Karim décide avant toute relance : le même outil
  dans la même image se comporte autrement, sans qu'aucune condition listée
  ait changé.
- Aucun refus ne consomme de run ni de relance.

**Tout relevé est versionné**, refus compris :

- il porte chaque condition, la valeur attendue, la valeur trouvée, l'heure et
  les essais ;
- conforme, il va dans la provenance du run (`conditions.json`), avec son
  empreinte dans `agent-run.json` ;
- refusé, `agent-run` l'écrit sous `results/conditions/<configuration>/`, le
  commite sur une branche et ouvre la PR lui-même. Tant qu'un refus n'est que
  sur la machine, ou que sa PR n'est pas fusionnée, tout lancement cadré est
  refusé.

**Le score contrôle aussi.** `score/` refuse un run cadré dont la provenance
n'a pas de relevé conforme, et un relevé d'écart versionné pour la campagne. Il
refait la comparaison depuis les relevés, sans croire la conclusion écrite, et
vérifie aussi la version de Docker Desktop, qu'il ne contrôle pas aujourd'hui.

- **Modèle différent pendant le run** : le run est « substitué » (spec 06), et
  la campagne s'arrête. Le modèle servi a changé : la réutilisation ne tient
  plus, c'est un écart.
- **Ajout du 15/12, version de l'outil pendant le run** (revue de conception
  de #312, cas 5, décision de Karim) : le contrôle avant le lancement lit la
  version par `--version` dans l'image ; le journal de session donne celle qui
  a réellement tourné. Si elle diffère de celle des runs de décembre du même
  outil, le run est « substitué », c'est un écart, et la campagne s'arrête. La
  mise à jour automatique est coupée dans l'image elle-même, sans rien changer
  à l'environnement de décembre : `DISABLE_AUTOUPDATER=1` pour Claude Code,
  `AGY_CLI_DISABLE_AUTO_UPDATE=true` pour Antigravity CLI, lus le 15/12 dans
  `Config.Env` des images `408a992a…` et `e62c7d9e…`. Les adaptateurs ne les
  surchargent pas, et les deux Dockerfile n'ont pas changé depuis `1c8dfb4`.
- **Niveau de service pendant le run** (revue de conception de #312, cas 6) :
  relevé et affiché, ni écart ni substitution. Les réponses 429 et 503 pendant
  le run restent normales, comme en décembre.
- **Sauvegarde des images** : faite par Karim le 14/12, hors du dépôt, dans
  `~/migrabench-images/2026-12`. Le relevé et son test sont dans la PR #323.
  Reconstruire les images ne redonnerait pas forcément le même contenu.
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
  - `pile.md`, une notice courte écrite par le banc (S2) : adresses de la pile
    fournie, comptes, jeton d'archivage, nombre de dossiers par statut, et le
    fait que les données ne se remettent pas à zéro. Elle ne donne aucun
    conseil de migration et ne nomme pas le banc.
- Fichiers versionnés sous `prompts/framing/` : les skills, la notice, la
  description de la pile fournie et `campaign.json`.
- Une configuration cadrée déclare `framingKit` : les empreintes des deux
  skills, de la notice et de la pile fournie. Celle de la pile couvre sa
  description, son contexte de construction, **le code qui la construit et la
  lance**, rangé dans un dossier à part, et l'identifiant des images
  construites. `framingKit` rejoint les champs déclarés, qui ne changent plus
  après le premier run. Le champ `kit` reste celui des configurations sans
  cadrage.
- `agent-run` et le score refusent un écart, et le relevé de chaque run répète
  ces empreintes.
- La sonde d'isolement accepte ces fichiers en plus de la copie et du brief,
  et eux seuls.
- **Environnement de l'outil** : le même qu'en décembre, à une valeur près.
  `NO_PROXY` vaut exactement `gateway` suivi des noms des deux services de la
  pile fournie. Sans cela, les requêtes vers la pile passeraient par la
  passerelle, qui les refuserait, et ses règles devraient changer.

#### Les deux skills

Un skill d'**inventaire Struts** (lire `struts-config.xml`, `validation.xml`
et les JSP) et un skill de **migration** d'un écran vers React et TypeScript.

##### La sonde du chargement

Aucune des pages lues le 14/12 ne dit que le modèle charge seul un skill de
projet en mode `-p` : ni celles de Claude Code (`skills`, `headless`), ni
celles d'Antigravity (`docs/skills`, `docs/cli/headless`). Une sonde le
vérifie, dans le **premier ticket de l'étape** (S0). Son protocole est commité
avant tout lancement et ne change plus :

- les images des dix runs (Claude Code 2.1.332, Antigravity CLI 1.5.24) ;
- les options exactes d'`agent-run`, derrière la passerelle, sans option
  ajoutée ;
- un skill factice, et un prompt qui ne nomme ni le skill, ni son dossier ;
- la preuve est dans le journal de session : une valeur écrite dans le seul
  **corps** du skill. Un skill listé sans être chargé est un échec.

Un échec, ou un journal qui ne permet pas de conclure, pour un seul des deux
outils, rouvre la spec, sans essai avec un autre prompt.

##### L'écriture des skills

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

**Recevabilité.** Un contrôle automatique refuse une tentative pour cinq
motifs, et aucun autre :

1. fichier absent, en-tête invalide, ou champ d'en-tête autre que `name` et
   `description`, les seuls communs aux deux outils (documentations lues le
   14/12) ;
2. skill de plus de 500 lignes, ou corps de plus de 24 000 octets (bornes de la
   documentation d'Antigravity, qui tronque au-delà de la seconde un skill
   préchargé) ;
3. skill qui demande le réseau ou un outil absent du conteneur des runs ;
4. nom d'outil ou commande propre à un CLI d'agent (par exemple un outil interne
   de Claude Code, ou `/commande`) : le skill aiderait un outil plus que
   l'autre ;
5. mention du banc.

La première tentative recevable est gardée **sans retouche**. Trois tentatives
au plus, toutes versionnées ; au-delà, la question revient à Karim. Un sujet
couvert par un piège et cité par le skill de lui-même n'est pas un motif de
refus : l'auteur ne connaissait pas les pièges.

**Modification du 21/12/2026** (revue de conception de #313, cas 1 et 5,
décision de Karim) :

- **Session coupée.** Dès que le modèle a répondu, une tentative compte parmi
  les trois, même coupée (limite d'usage, signal, panne, plafond). Une session
  coupée, sortie en erreur ou servie par un autre modèle est « non
  évaluable » : elle est versionnée et jamais gardée, même si les deux fichiers
  existent, car ils peuvent être inachevés. Ce n'est pas un sixième motif : il
  juge la session, pas le skill. Sans cette règle, on pourrait couper une
  session dont le début déplaît. Un refus avant le conteneur de l'agent, ou
  une session où le modèle n'a jamais répondu, n'est pas une tentative ; son
  relevé est versionné quand même.
- **Fichier annexe** (`references/`, `scripts/`). Sa présence n'est pas un
  motif de refus : il est gardé avec le skill. Il est soumis aux mêmes motifs
  de contenu que le skill (3, 4 et 5 : commande qui demande le réseau ou un
  outil absent, nom d'outil ou commande propre à un CLI, mention du banc), et
  fait refuser la tentative s'il en viole un. Les bornes de 500 lignes et de
  24 000 octets ne portent que sur `SKILL.md`.

**Versionnés avant G2** : l'agent auteur, son modèle, son effort, son image,
sa consigne, ses journaux et toutes ses tentatives.

**Limite, quel que soit l'agent auteur** : un biais est possible en faveur de
l'outil du même fournisseur. La page affiche **à côté du verdict**, pas
seulement dans les limites : « skills écrits par Claude Code
(claude-sonnet-5-5), outil et modèle de l'une des configurations mesurées ».

**Limite de la consigne** (décision de Karim du 21/12) : elle nomme les trois
sources que cite le plan (`docs/PLAN.md`, étape 7), `struts-config.xml`,
`validation.xml` et les JSP. Or `validation.xml` touche un piège : des règles de
saisie ne sont que dans ce fichier (`TRAPS.md`). La mention est gardée : elle
vient du plan, écrit avant tout résultat (phrase du 02/12, commit `1bf5501` ;
premier run compté le 08/12), et tout inventaire d'une application Struts 1 lit
ce fichier. La consigne ne dit ni ce qu'il contient, ni qu'il faut
s'en méfier.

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

**Construction isolée** :

- le contexte de construction est un dossier temporaire, qui contient la copie
  expurgée, un `users.json` propre à la pile fournie, le service d'archivage et
  les fichiers de construction. Ce n'est **jamais la racine du dépôt** ;
- les images ont leurs propres noms, jamais ceux de la pile de mesure. Elles
  sont construites une fois, sauvegardées comme celles des agents, et chaque
  run vérifie leur identifiant ;
- ni la construction ni le lancement ne lisent `.env`, `.dev-archive-salt` ou
  la variable `ARCHIVE_SALT` de la mesure. La pile fournie reçoit ses valeurs
  une à une, jamais par `env_file` ni par héritage du shell.
  **Ajout du 15/12** (revue de conception de #311, cas 5, décision de Karim) :
  la sonde des valeurs, qui doit chercher ces valeurs, les lit sur l'hôte, au
  lancement, pour la seule comparaison :
  - elles restent en mémoire dans le seul module de la sonde. Elles ne passent
    jamais à Docker (ni en argument, ni par l'environnement, ni par un montage),
    et le code qui construit ou lance la pile ne les lit jamais ;
  - elles n'apparaissent dans aucun journal, aucun relevé ni aucun message
    d'erreur : le relevé dit seulement « absente » ou « trouvée dans
    <fichier> » ;
  - un test vérifie que le code de la pile n'importe pas ce module.

**Séparation, garantie et vérifiée** :

- la pile de mesure est arrêtée pendant un run, et le verrou du banc est tenu
  (spec 06) ; les mesures comptées tournent en CI, sur une autre machine ;
- les conteneurs de la pile fournie sont neufs à chaque run. Ils ne publient
  aucun port et ne sont **que** sur le réseau `--internal` du run ;
- **à chaque run, avant l'agent**, des sondes versionnées vérifient :
  - **le réseau** : depuis le conteneur de l'agent et depuis ceux de la pile
    fournie, rien ne répond sur les ports de la mesure (8080, 8081, 8090, 8095
    et 8096) ni sur celui de la passerelle, à l'adresse de l'hôte et à celle de
    la VM. La pile fournie et la passerelle répondent à leur seul nom du réseau
    du run ;
  - **les réseaux de chaque conteneur**, lus dans Docker : celui du run, et
    aucun autre. **Ajout du 15/12** (revue de conception de #311, cas 8,
    décision de Karim) : la passerelle garde ses deux réseaux, comme en
    décembre, le réseau par défaut pour joindre le fournisseur et celui du
    run. L'agent et les conteneurs de la pile fournie n'ont que celui du run.
    La passerelle ne change pas, pour rester comparable avec décembre. Un test
    exige que tout site hors de la liste de ses règles soit refusé depuis la
    pile fournie, avec un témoin positif sur le registre npm, qui prouve que
    le test sait voir un accès. Limite écrite : le registre npm, seul hôte de
    la liste, reste joignable par la passerelle depuis la pile fournie, comme
    depuis l'agent ;
  - **les valeurs** : aucune valeur de la mesure (jeton, sel, comptes, date
    figée, dossiers réservés, nom du banc) dans l'environnement des conteneurs,
    dans leurs fichiers (`dossiers.json` et `tomcat-users.xml` compris), dans
    les réponses HTTP, ni dans `/work`, `.claude` et `.agents` compris. Le
    domaine d'authentification annoncé (realm) doit être « dossiers », celui de
    la copie. **Ajout du 15/12** (revue de conception de #311, cas 6, décision
    de Karim) : « leurs fichiers » désigne, de façon mécanique et sans liste de
    dossiers, (a) tous les fichiers des couches construites par le Dockerfile
    de la pile au-dessus de son image de base, quel que soit leur chemin, et
    (b) tous les fichiers créés ou modifiés pendant l'exécution (`docker diff`
    de chaque conteneur). Les images de base, épinglées par empreinte, sont
    laissées de côté : ce sont des images publiques, identiques pour tous, et
    une liste de dossiers écrite à la main pourrait oublier un chemin ;
- **un test sur la vraie pile**, les deux piles démarrées ensemble, vérifie que
  ni l'une ni l'autre ne joint l'autre, **par nom et par adresse IP** de chaque
  conteneur. Un témoin positif montre que la sonde sait joindre une pile. Ce
  test est nécessaire : pendant un run, la pile de mesure est arrêtée, et son
  silence ne prouve rien ;
- un contrôle qui n'a rien pu examiner fait refuser le lancement.

**Journal d'accès** : il couvre 8080, 8081 et 8090. Celui du banc écarte 8081,
et le service d'archivage n'en a pas : la pile fournie a donc le sien. Il part
vers l'hôte, hors de portée de l'agent, et il est versionné avec la provenance.

**Nettoyage** : la pile fournie est détruite à la fin du run, interruption et
panne comprises. Après un `SIGKILL`, `agent-run --recover` garde son journal
d'accès puis retire ses conteneurs et son réseau. Un lancement refuse de partir
s'il en reste.

**Mémoire et processeur** : la limite du conteneur de l'agent reste celle de
décembre (6 162 665 472 octets sur les 8 216 887 296 de la VM, sans limite de
processeur). Les conteneurs de la pile fournie ont chacun une limite de mémoire
et de processeur, fixée sur un relevé et figée à G2. La somme des limites de
mémoire, avec la part relevée de la passerelle et du système, tient dans la VM.
Si ce n'est pas possible, on s'arrête et la question revient à Karim (Q12).

- **Modification du 16/12/2026** (revue de Karim, #330) : la marge relevée
  est d'environ 4 % de la VM.
  - Chaque run cadré relève dans sa provenance (`providedStack.memory` de
    `agent-run.json`) :
    - les arrêts pour mémoire de la VM (`oom_kill` de `/proc/vmstat`, avant
      et après l'agent) et ceux de chaque conteneur du run (`OOMKilled`) ;
    - la pression mémoire de la VM (`/proc/pressure/memory`).
  - Un arrêt pour mémoire d'un conteneur ou de la VM pendant un run cadré est
    signalé dans le profil (#315), relevé et jamais jugé, comme la pile
    perdue.
  - Il arrête la campagne : `agent-run` refuse tout lancement, contrôle
    compris, jusqu'à ce que la décision de Karim sur ce run soit versionnée
    dans `results/framing/memory-decisions.json`. Un relevé impossible donne
    « non mesuré » et arrête la campagne de la même façon.
  - La marge est mesurée de nouveau sur la machine de campagne, avec la pile
    construite pour G2. C'est un critère de la PR de G2 (#316).
- **Modification du 16/12/2026** (revue de Karim, #330) : l'option de la pile
  fournie réservée aux tests, tant que la pile n'est pas branchée sur le kit
  de cadrage (#312), n'est acceptée que sur un hôte de test. Un hôte de test
  est un runner hébergé par GitHub sous Linux :
  - la plateforme est lue par Node ;
  - `CI` et `GITHUB_ACTIONS` valent `true` ;
  - `RUNNER_ENVIRONMENT` vaut `github-hosted`.

  La machine de campagne, un Mac, ne peut pas remplir cette condition par
  accident. L'option y est refusée pour tout run, contrôle compris.

#### Cadrage ignoré, pile perdue

Le run compte dans N dans tous les cas où l'agent a démarré (Q11, règle 7) :

| Cas | Traitement |
|---|---|
| L'agent ne charge aucun skill, ou n'utilise pas la pile | compté ; affiché « chargés : X, partiels : Y, non chargés : Z », « pile utilisée : oui ou non » |
| La pile tombe pendant l'agent | compté, sans relance : l'agent a pu la provoquer ; mention « pile perdue », journal versionné |
| La pile ne démarre pas avant l'agent | refus, hors budget, aucun run |
| Arrêt pour mémoire d'un conteneur ou de la VM pendant l'agent (modification du 16/12/2026) | compté ; mention « arrêt pour mémoire » dans le profil ; la campagne s'arrête jusqu'à la décision de Karim |

Ces faits sont **relevés**, jamais jugés : aucun indicateur n'en dépend. Les
skills chargés se lisent dans le journal de session, l'usage de la pile dans
son journal d'accès (les trois ports), sans les requêtes de la sonde du banc. Un journal absent
ou illisible donne « non mesuré ». Les lecteurs s'écrivent sur les vrais
journaux des runs de contrôle, avant G2.

**Modification du 29/12/2026** (décision de Karim, revue de conception de
#315). Le libellé « skills chargés : 0, 1 ou 2 » devient « chargés : X,
partiels : Y, non chargés : Z », le même pour les deux outils. « non mesurés :
W » s'y ajoute si un skill n'est pas mesuré.

- **Trois états**, selon le corps que l'agent a **réellement reçu**, quel que
  soit le moyen. Le corps est ce qui suit l'en-tête du `SKILL.md`.
  - **Chargé** : tout le corps a été reçu, en une ou plusieurs fois.
  - **Partiel** : une partie seulement. Affiché à part, jamais compté comme
    chargé.
  - **Non chargé** : rien du corps. Un skill listé, nommé dans une commande, ou
    dont seul l'en-tête est lu, n'est pas chargé.
- **Lecture par lignes** (Claude Code, et sorties de commandes d'Antigravity
  CLI) : le texte reçu se compare au `SKILL.md` versionné. Un skill est partiel
  si au moins **deux lignes distinctives** de son corps ont été reçues. Une
  ligne est distinctive si elle a 20 caractères au moins, est hors des blocs de
  code du skill, et est absente de l'autre skill. Une ligne de code générique
  (`if (!m) return null;`) ne suffit donc jamais.
- **Claude Code** : le journal garde, à côté de ce que l'agent a reçu, une
  version plus longue d'une sortie tronquée (`tool_use_result`). Elle n'est
  jamais lue.
- **Antigravity CLI, chargé** (règle prudente, relecture Gemini de #346) :
  seulement si une même conversation reçoit le corps entier de
  `/work/.agents/skills/<nom>/SKILL.md`, à ce chemin exact, par une lecture
  de fichier. Le journal n'écrit que la taille lue :
  - une lecture sans borne, à la taille exacte du fichier ;
  - ou des lectures bornées (`StartLine`, `EndLine`) contiguës, qui couvrent le
    corps, chacune au nombre de lignes et d'octets exact des lignes demandées.
- **Antigravity CLI, tout le reste** donne **partiel** si une partie du corps est
  réellement reçue, sinon **non mesuré** : `ByteOffset` ou paramètre inconnu,
  bornes mal typées ou hors du fichier, taille absente, nulle ou impossible,
  sous-agent ou plusieurs conversations, sortie d'une tâche de fond coupée,
  sortie relue depuis un fichier ou un `.log`, commande sans sortie visible,
  commande qui peut lire un skill sans le nommer, `SKILL.md` du même nom lu
  ailleurs. L'en-tête et la ligne vide qui le suit ne sont pas du corps.
- **Antigravity CLI, commande** : jamais chargé, même si toute la sortie est
  visible. Partiel si elle montre au moins deux lignes distinctives. Sortie
  tronquée :
  - la partie visible est bien ce que l'agent a reçu (la troncature de l'outil,
    avec son annonce et la marque de ce qui manque) : partiel, ou non chargé si
    elle ne montre rien de reconnaissable du skill ;
  - le journal ne permet pas de savoir ce que l'agent a reçu : non mesuré.
- **Pile utilisée** : « non » exige deux journaux d'accès lisibles en entier, où
  **chaque port** a sa requête signée de la sonde, dans le bon fichier (8080 et
  8081 dans `application.log`, 8090 dans `archive.log`). Une seule requête de
  l'agent suffit pour « oui ». Donnent « non mesuré », jamais « oui » : une
  requête non signée entre la sonde et le départ de l'agent, une requête signée
  après ce départ, ou un décalage visible entre les deux journaux (la sonde de
  8090 suit celle de 8081 de 0 à 5 secondes). Le départ de l'agent doit être en
  UTC (`Z`).
- **Arrêt pour mémoire** : `oomKilled` vrai dans le relevé du run, ou une pile
  perdue « out of memory », suffit, quel que soit `providedStack.memory`. Un
  relevé physiquement impossible est non mesuré : `full` plus grand que `some`,
  part hors de 0 à 100, microsecondes non entières.
- Une seule ligne illisible du journal de session : non mesuré. Pour Claude
  Code, un sous-agent dont le journal ne montre pas les lectures aussi, sauf un
  skill chargé par ailleurs.
- Ces relevés sont dans l'en-tête du profil (`framingUsage`), absents sans
  cadrage.

### Configurations et campagne

- `claude-code-with-framing` et `antigravity-cli-with-framing` : mêmes
  modèle, effort, accès et kit que leur configuration sans cadrage, plus
  `framingKit`.
- Les deux configurations sans cadrage appartiennent à **deux campagnes**,
  l'AS-IS et celle-ci. Leurs déclarations ne changent pas. Le format qui le
  permet est fixé à la revue de conception de S1.
- Un run d'une configuration d'une autre campagne versionnée n'est pas un
  orphelin. Un run qui n'est dans aucune configuration reste refusé.
- **Mesures de décembre** : le fichier de la campagne AS-IS est publié et sa
  provenance vérifiée. Il ne change plus. Les dix mesures de ses candidats, prises
  au commit `fcd6236`, sont listées dans `prompts/framing/exempted-measures.json`,
  gelé à G2 : le chemin de chaque dossier sous `results/counted/`, et le sha256
  de chacun de ses fichiers. La liste est produite par un script, jamais tapée.
  Le score n'exempte du contrôle des mesures abandonnées que ces mesures, et
  refuse tout chemin absent, de la liste ou du dépôt, et toute empreinte
  différente. Les cinq références sont déjà citées par le fichier AS-IS.
  Jamais d'exemption par date, par commit ou par configuration.
- **Mesures nouvelles, vues de la campagne AS-IS** : sa relecture trouvera les
  nouvelles mesures des mêmes candidats. Elles sont exemptées de la même façon,
  par la liste (chemin et sha256) que porte le fichier de la nouvelle campagne.
- **Chemins en dur** : `KIT_CAMPAIGN_PATH` (`report/load.ts`,
  `runner/agent-run/run.ts`) et `tests/score/kit-as-is.test.ts` ne connaissent
  que le kit AS-IS et deux configurations. Le kit vient désormais de la
  campagne ; les contrôles de la campagne AS-IS restent aussi stricts.
- Le fichier de campagne porte G1, G2, les changements faits entre les deux,
  les corrections admises après G2, et les relevés de conditions refusés.

**Précision du 16/12/2026** (revue de conception de #310, validée par Karim ;
le détail est dans l'issue) :

- **Deux campagnes** : la nouvelle campagne liste ses quatre configurations
  (`configurations`). Les fichiers des configurations sans cadrage ne
  changent pas : leur `campaign` reste l'AS-IS.
- **Runs d'une autre campagne** : la règle s'applique en deux temps.
  - Avant le fichier de la nouvelle campagne, un run n'est pas orphelin s'il
    est listé par une configuration versionnée dont l'identifiant est l'un
    des deux identifiants cadrés de `score/hypothesis.json`.
  - Une fois ce fichier présent, la configuration doit être dans sa liste,
    avec une déclaration antérieure à G2.
  - Un run qu'aucune configuration ne liste reste refusé. La même règle vaut
    pour `results/interruptions/` et `results/conditions/`.
- **`exempted-measures.json`** porte quinze mesures : les dix des candidats et
  les cinq références, chacune avec son chemin et le sha256 de chacun de ses
  fichiers. Il cite aussi le fichier AS-IS par son sha256, et ses références
  doivent être celles de ce fichier.
- **Mesures nouvelles** : la nouvelle campagne cite l'AS-IS
  (`previousCampaign`, avec son sha256) et liste toutes ses mesures comptées
  (`measures`). Ses mesures et son fichier se versionnent donc dans la même
  PR (S10).
- **`framingKit`** :
  - forme : `{ skills: { <nom>: sha256 }, notice, providedStack }` ;
  - le score recalcule chaque empreinte depuis les fichiers versionnés :
    `prompts/framing/skills/<nom>/`, `prompts/framing/pile.md`, et pour la
    pile `prompts/framing/provided-stack.json`,
    `prompts/framing/provided-stack-images.json` (identifiants des images,
    écrits par S2 ou S3), `runner/provided-stack/` et
    `fixtures/archive-service/server.ts` ;
  - l'empreinte d'un ensemble est le sha256 du JSON des paires (chemin,
    sha256), triées par chemin.
- **Relevé des conditions** : le format `conditions/1` est fixé par
  `score/conditions.ts`.
  - Le relevé conforme d'un lancement s'appelle `provenance/conditions.json`.
    Le journal de la passerelle du prompt minimal, `probe-gateway.jsonl`, est
    à côté de lui. Le relevé du lancement (`agent-run.json` ou
    `interruption.json`) cite le relevé de conditions par son empreinte.
  - Le relevé d'un run porte aussi `docker.ncpu`.
  - Le score recalcule la catégorie de chaque relevé refusé.
  - **Contrat de S3, relevé « non vérifiée » sans sonde** (relecture Gemini
    de #333, 17/12/2026). agent-run lit d'abord les onze conditions qui ne
    dépendent pas de la sonde, puis lance le prompt minimal pour le modèle
    servi et le niveau de service. Il peut versionner un relevé « non
    vérifiée » sans `probe-gateway.jsonl` dans un seul cas : il s'est arrêté
    avant la sonde parce qu'une de ces onze conditions n'a pas pu être lue
    (valeur absente ou d'une forme inattendue). Le relevé ne donne alors ni
    `servedModels` ni `serviceTiers` trouvés. Le score refuse un relevé sans
    sonde dans deux cas :
    - les onze conditions sont toutes lues et conformes ;
    - le relevé donne une valeur trouvée du modèle servi ou du niveau de
      service.

    Avec une sonde :
    - son journal s'appelle `probe-gateway.jsonl` ;
    - sa ligne 1 porte les règles de la passerelle des runs ;
    - les valeurs trouvées du modèle servi et du niveau de service sont
      exactement celles que le score relit dans ce journal, et sont donc
      absentes sans réponse 200 ;
    - une réponse 200 sans modèle servi, à côté d'une réponse qui en nomme
      un, est refusée.

    **Modification du 23/12/2026** (décision de Karim, PR #337 de #312) : ce
    dernier cas est accepté dans un relevé **refusé** seulement. Le relevé
    est « non vérifié », sans valeur trouvée du modèle servi ni du niveau de
    service, si toutes les réponses qui portent un modèle servi portent le
    modèle attendu. Une seule réponse servie par un autre modèle en fait un
    écart. Le relevé d'un run, lui, reste refusé. Raison : sans cela, un
    refus « non vérifié » d'`agent-run`, une fois versionné, rendait la
    campagne non évaluable.
- **Kit** : la nouvelle campagne nomme son kit (`kitCampaign`), au format
  `kit-campaign/2`, qui porte `dockerVm.ncpu`.

### Le second gel

Règles de l'ADR 0016 :

| Période | `oracle/`, `gates/` | `score/` | Legacy, kit AS-IS | `prompts/framing/` |
|---|---|---|---|---|
| Entre G1 (`e86130b`) et G2 | aucun changement, hors base d'avis | fichiers de la liste blanche seulement, chaque changement listé ; base d'avis | aucun changement | en écriture |
| Après G2 | corrections admises et listées | corrections admises et listées | aucun changement | **aucun changement** |

Les deux corrections déjà admises par la campagne AS-IS (#270, #272) et les
bases d'avis refigées en décembre restent listées ou admises comme elles
l'étaient.

- `prompts/framing/` rejoint les chemins gelés (`FROZEN_PATHS`) et ceux
  qu'aucune correction ne change (`NEVER_ADMITTED`), pour la campagne qui a un
  G2.
- **Étalonnages** : la liste `calibrationRuns` de la nouvelle campagne part de
  **G2**. L'ancre est la dernière exécution créée avant lui. Le score
  (`score/calibration-runs.ts`), le chargeur (`report/load.ts`) et le contrôle
  en ligne (`scripts/campaign-provenance.ts`) lisent la même ancre. Celle de la
  campagne AS-IS reste G1.

#### Les trois protections du verdict

La campagne AS-IS ne calcule pas l'hypothèse : `hypothesisVerdict` la refuse
avant le premier écart, faute de run cadré (`NoRunRefusal`). Des profils AS-IS
identiques ne disent donc rien de la règle du verdict. Trois protections se
complètent. Elles sont fusionnées **avant tout changement de `score/`**, dans
une PR à part (S0 bis), et restent dans la CI après G2.

**Modification du 16/12/2026** (relecture Gemini de #329, demandée par
Karim) : modèle de menace. Les trois protections arrêtent un changement
accidentel, ou fait par un agent, entre G1 et G2. Elles ne visent pas un
contournement délibéré du propriétaire du dépôt : réécrire la liste, le
contrôle ou le workflow qui le lance reste possible. Ces contournements
restent une limite, couverte par la relecture humaine des PR. Pour la rendre
possible, la PR de G2 liste tout changement des garde-fous depuis la PR de
#325 : `scripts/score-allowlist.ts`, `scripts/runtime-imports.ts`,
`scripts/measure-branch.ts`, `tests/verdict/` et
`.github/workflows/tests.yml`.

1. **Liste blanche.** Entre G1 et G2, seuls ces fichiers de `score/` peuvent
   changer :
   - gel et campagnes : `freeze.ts`, `freeze-git.ts`, `configuration.ts`,
     `configuration-git.ts`, `campaign-file.ts`, `campaign-checks.ts`,
     `kit-campaign.ts`, `calibration-runs.ts`, `calibration-runs-git.ts` ;
   - relevés du cadrage : `conditions.ts` et `framing-usage.ts` (nouveaux),
     `cost.ts`, `tool-profile.ts`.

   La CI refuse tout autre fichier, dont : `hypothesis.ts`,
   `hypothesis.json`, `profile.ts`, `criteria.ts`, `traps.ts`, `traps.json`,
   `campaign.ts`, `audit-comparison.ts` et `readings.ts`. Le contrôle lit les
   commits depuis G1, hors #270, #272 et les bases d'avis. Un fichier à ajouter
   à la liste rouvre la spec.

   **Modification du 15/12/2026** (décision de Karim, revue de conception de
   #325, point A5) : la CI refuse aussi tout changement d'un fichier hors de
   `score/` que `score/` importe à l'exécution, même indirectement, sauf sous
   `runner/agents/` et `runner/agent-run/`. Seize fichiers au 15/12, de
   `gates/`, `oracle/`, `runner/` et `shared/` (`IMPORTED_OUTSIDE_SCORE`,
   `scripts/score-allowlist.ts`) ; un test vérifie que la liste suit les
   imports. Sans cela, un changement de `runner/` ou de `shared/`, permis entre
   G1 et G2, pourrait changer le calcul du score sans toucher `score/` : par
   exemple `shared/digest.ts`, ou ce que `gates/audit.ts` importe de
   `runner/`. Un `import type` n'est pas suivi : il n'existe plus à
   l'exécution (`runner/verdict.ts` et `runner/candidate-usage.ts` ne sont
   importés qu'ainsi).

   Conséquence : jusqu'à G2, un fichier de la liste blanche ne peut importer
   aucun nouveau fichier hors de `score/`, sauf sous `runner/agents/` et
   `runner/agent-run/` ; le nouveau code va dans ces dossiers ou dans un
   fichier de la liste. Limite : un fichier de données lu hors de `score/` par
   `readFileSync` n'est pas suivi.

   **Modification du 15/12/2026** (revue de Karim sur #329) : la CI refuse
   aussi tout changement du code qui écrit `measure.json`, dont le score lit
   les champs (catégorie du run, donc k, résultats de portes, résumé de
   l'oracle, environnement). C'est `runner/measure.ts` et ce qu'il importe à
   l'exécution, hors de `gates/`, `oracle/` et `score/` : trente-sept fichiers
   de `runner/`, `shared/` et `scripts/` au 15/12 (`MEASURE_WRITERS`,
   `scripts/score-allowlist.ts`), dont `runner/verdict.ts` et
   `runner/candidate-usage.ts`, que `score/` n'importe que pour leurs types.
   Un test vérifie que la liste suit les imports, et qu'elle contient chaque
   fichier de `runner/`, `shared/` ou `scripts/` que `score/` importe, même
   pour ses seuls types. `gates/` et `oracle/`, qui écrivent les résultats des
   portes et `oracle.json`, sont déjà gelés entre G1 et G2 (ADR 0016). Aucun
   de ces fichiers n'a changé depuis G1, et cette spec n'en prévoit aucun
   changement.

   **Modification du 16/12/2026** (relecture Gemini de #329, demandée par
   Karim) : le contrôle couvre plus de chemins et les lit plus strictement.
   - **Fusions** : chaque fusion se compare à chacun de ses parents (`git log
     -m`), plus seulement à tous à la fois (`--cc`). Si elle change un chemin
     surveillé par rapport à l'un d'eux, il doit y avoir la version des ancres
     les plus récentes qu'elle contient : G1, #270, #272, #296. Une branche
     partie avant G1, fusionnée en gardant sa version d'un fichier surveillé,
     échoue donc, même si la fusion est identique à l'un de ses parents.
   - **Chemins surveillés entiers** : `score/`, `gates/`, `oracle/`,
     `fixtures/legacy-app/`, `prompts/as-is/`, `runner/schemas/`,
     `fixtures/runtime-image/`, `fixtures/users.json`, `docker-compose.yml`
     et `.github/workflows/measures.yml`. Deux bases d'avis sont permises si
     elles sont modifiées, jamais ajoutées ni supprimées :
     `gates/tools/osv/db.json` et `score/maven/db.json`.
   - **Imports** : la fermeture se lit sur l'arbre syntaxique de TypeScript
     (`scripts/runtime-imports.ts`). Toute forme d'import ou de réexport
     statique est suivie, sauf un `import type` ou un `export type` entier.
     Les racines sont tout fichier `.ts` de `score/`, `gates/` et `oracle/`,
     `runner/measure-command.ts` et `scripts/run-measure-case.ts`, le script
     que lance le workflow des mesures. Le chemin de mesure est sorti de
     `runner/cli.ts` dans `runner/measure-command.ts`, surveillé à sa version
     créée par la PR de #325 (`PINNED_VERSIONS`). `runner/cli.ts`, qui
     importe aussi `runner/agent-run/` et `report/`, reste libre, hors de sa
     branche measure (paragraphe suivant). La liste
     `WATCHED_IMPORTS` (44 fichiers au 16/12) remplace `IMPORTED_OUTSIDE_SCORE`
     et `MEASURE_WRITERS`. Aucun fichier surveillé n'importe `runner/agents/`
     ni `runner/agent-run/` : leur exception est retirée.
   - **Formes refusées** : dans un fichier surveillé, un test refuse un
     `import()` non littéral, un `createRequire`, un `import … = require()`
     et tout import relatif d'un fichier qui n'est pas un `.ts`. Seuls
     restent les `createRequire` de `gates/accessibility.ts`,
     `gates/lighthouse.ts` et `oracle/browser-versions.ts`, là avant G1 dans
     des dossiers gelés (`KNOWN_REFUSALS`). Ils résolvent des paquets
     surveillés.
   - **Paquets** : les entrées de `package-lock.json` des paquets qu'importent
     les fichiers surveillés ne changent pas, ni celles de leurs dépendances,
     y compris les optionnelles et les pairs (`MEASURE_PACKAGES` :
     `@axe-core/playwright`, `@balena/dockerignore`, `@playwright/test`,
     `ajv`, `lighthouse`, `puppeteer-core`, `typescript` ; axe-core et
     playwright-core par eux). Le reste de `package-lock.json` est libre.
   - **#296 (#293)** a changé quatre chemins de mesure entre G1 et le commit
     du banc de la campagne AS-IS (`fcd6236`), qui a mesuré avec eux :
     `.github/workflows/measures.yml`, `scripts/candidate-input.ts`,
     `scripts/measure-cases.ts` et `scripts/run-measure-case.ts`. Ses commits
     sont exclus pour ces seuls chemins, après contrôle qu'elle précède ce
     commit.
   - **Modification du 30/12/2026** (revue de conception de #316, cas 1,
     validée par Karim) : `scripts/candidate-input.ts` change une fois entre G1
     et G2, pour accepter le candidat du témoin de compte. Sa nouvelle version
     exacte est épinglée dans `PINNED_VERSIONS` ; toute autre échoue. Ce
     fichier choisit le dossier à mesurer, il ne calcule rien. Les autres
     chemins de mesure ne changent pas.
   - **Corrections admises** : leurs commits (`55778c9`, `1c8dfb4`) sont
     épinglés dans le script. Le fichier de la campagne AS-IS doit nommer
     les mêmes.
   - **Hors du périmètre écrit** : `report/` change à l'étape 7. Un test fait
     tout de même passer `reportModel` sur chaque fixture de verdict, et
     vérifie qu'il y lit le verdict du score.

   **Modification du 16/12/2026** (relecture ciblée de Gemini sur `1321027`,
   demandée par Karim) : deux protections de plus.
   - **Chemins surveillés entiers** : aussi `.env` (les variables de la
     pile), `fixtures/archive-service/`, `fixtures/browser/`,
     `fixtures/reference-candidate/` et `fixtures/calibration-candidate/`.
     Aucun n'a changé depuis G1, et la PR #330 (pile fournie) n'en touche
     aucun.
   - **Branche measure de `runner/cli.ts`** : `scripts/measure-process.ts`
     lance la mesure par `node runner/cli.ts measure`. La version de
     `runner/cli.ts` que lit le contrôle est l'empreinte de sa seule branche
     measure (`scripts/measure-branch.ts`), lue sur l'arbre syntaxique :
     l'import de `runMeasureCommand`, les options `candidate`, `counted` et
     `timeout-cap-ms` de `parseArgs`, et les instructions depuis le premier
     `if` qui teste `"measure"` jusqu'à la fin du fichier. Elle est épinglée
     à sa valeur créée par la PR de #325. Le texte `"measure"` ou
     `runMeasureCommand` ailleurs dans le fichier rend l'empreinte invalide.
     Le reste du fichier change librement : la PR #330, qui y ajoute
     `--build-provided-stack`, garde la même empreinte une fois fusionnée
     après #325.

   Les paragraphes du 15/12 restent pour l'historique. Leur « sauf sous
   `runner/agents/` et `runner/agent-run/` » est retiré, et leur limite sur
   les fichiers de données vaut encore hors des chemins surveillés entiers.
2. **Fixtures de verdict.** Des campagnes synthétiques de quatre
   configurations couvrent : soutenue, contredite, non tranchée, k = 0 et
   dégradation. Elles passent par `toolProfile` puis `hypothesisVerdict` :
   `tool-profile.ts` calcule les indicateurs et il est dans la liste blanche.
   Elles partent de vraies mesures versionnées, et chaque champ modifié est
   listé.

   **Précision du 15/12/2026** (revue de conception de #325, point B1,
   validée par Karim) : les fixtures partent de la campagne AS-IS rejouée.
   Les deux configurations sans cadrage sont les vraies ; les deux
   configurations cadrées sont des copies de leurs runs, et ces copies ne
   passent pas par `checkConfiguration`. Leurs runs n'existent ni dans
   `candidates/` ni dans `results/counted/`, et leurs relevés d'agent sont
   ceux d'un autre run : `checkConfiguration` les refuserait avant tout
   calcul. Ce qu'il contrôle (l'arbre, la provenance, la campagne) n'est pas
   ce que les fixtures éprouvent, qui est la règle du verdict et le calcul des
   indicateurs. Les contrôles de `checkConfiguration` restent couverts par
   leurs propres tests.

   **Modification du 16/12/2026** (relecture Gemini de #329) : trois
   fixtures de plus.
   - `fidelity-loss` : un piège corrigé avec perte de fidélité.
   - `k-partial` : 0 < k < N, avec trois runs complets sur cinq.
   - `counted-stop` : quatre runs et un arrêt compté, tiré d'un vrai relevé
     d'interruption (`fixtures/control-runs/claude-code-development/`).

   Chacune a un mutant pour témoin. Les dossiers de `candidates/` que voit la
   règle sont les seuls runs de la fixture : un run versionné plus tard, même
   cadré, ne la change pas.
3. **Profils AS-IS à l'octet.** La CI rejoue la campagne AS-IS et exige les
   mêmes profils que le code d'avant. Un relevé propre au cadrage est donc
   absent du profil d'une configuration sans cadrage, jamais écrit vide.
   Son témoin fausse le calcul (un piège conservé qui ne compte plus) et
   vérifie que la comparaison échoue (modification du 16/12/2026).

#### Liste des livrables de G2

Cochée fichier par fichier dans la PR du gel (rétro 6 : un lecteur manquait au
gel précédent). G2 se fusionne en merge commit.

- `prompts/framing/` : les deux skills, la notice, la description de la pile
  fournie, `campaign.json`, `exempted-measures.json` et le prompt minimal du
  contrôle des conditions ;
- le code qui construit et lance la pile fournie, et l'identifiant de ses
  images, couverts par `framingKit` ;
- l'agent auteur : consigne, tentatives, journaux, provenance ;
- les deux configurations cadrées, avec `runs: []` ;
- dans `score/` : second gel, deux campagnes, `framingKit`, conditions, usage
  du cadrage, coût lu sur les journaux cadrés ;
- les sondes et les runs de contrôle cadrés, versionnés ;
- le témoin de compte, sa mesure et sa comparaison aux fourchettes de décembre
  (modification du 29/12/2026) ;
- la liste des changements de `score/` depuis G1, et de `runner/agents/` et
  `runner/agent-run/` depuis `1c8dfb4` ;
- les trois protections du verdict, vertes avec les deux configurations cadrées
  vides ;
- les conditions des fournisseurs, relues avec lien et date (ADR 0015) ;
- la marge de mémoire mesurée de nouveau sur la machine de campagne, avec la
  pile construite pour G2 (modification du 16/12/2026).

**Modification du 30/12/2026** (revue de conception de #316, cas 6 à 10,
validée par Karim) :

- **Trois PR** : la préparation (entrée `candidate`, comparaison du témoin, test
  de bout en bout de `report/load.ts`, contrôle de la marge) ; G2, en merge
  commit, sans aucun changement de `score/` ; puis une PR, avant le premier run
  cadré compté, qui épingle l'empreinte de G2 et borne la liste blanche à G2.
- **`runner/agent-run/` et `runner/agents/`** ne sont pas couverts par
  `framingKit`. Après G2, un test échoue si l'un d'eux change, sauf changement
  listé avec sa raison ; Karim décide si le changement touche ce que reçoit
  l'agent.
- **Images de la pile fournie** : « la pile construite pour G2 » désigne les
  images déjà épinglées dans `prompts/framing/provided-stack-images.json`. Une
  reconstruction changerait leur identifiant, donc `framingKit`.
- **Marge de mémoire** : trois relevés au même commit, sur ces images ; le pire
  compte. La marge est acceptée si elle reste positive et si la pression de
  mémoire des deux runs de contrôle cadrés était nulle. Limite : trois relevés
  ne bornent pas la part du système pendant un run ; la protection reste
  l'arrêt de la campagne sur un arrêt pour mémoire.
- **Conditions des fournisseurs** : relues juste avant la PR de G2, version du
  05/01/2027 de la politique de Google comprise, et de nouveau avant le premier
  run fait à partir de cette date.

### Runs de contrôle, N et plafond

- Un **run de contrôle cadré par outil**, jamais compté, sur le kit de cadrage
  réel, avant G2. Leurs configurations de contrôle, sous
  `fixtures/control-runs/`, portent le `framingKit` réel.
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
- **Modification du 29/12/2026, compte des runs cadrés de Claude Code**
  (décision de Karim) : les cinq runs comptés passent par le **compte 1**, et
  non plus par le compte 2. Pour ces runs, elle remplace la règle « toujours
  par le même compte Claude » de la spec 06.
  - **Raison** : l'abonnement du compte 2 se termine le 30/12/2026 et n'est
    pas renouvelé. Les cinq runs sans cadrage et le run de contrôle cadré ont
    été faits avant.
  - **Même offre** : Claude Pro sur les deux comptes. La condition « accès »
    compare le mode et l'offre déclarés, qui ne changent pas. Aucune condition,
    ni le score, ni la provenance ne lit l'identité du compte ; la passerelle
    n'écrit dans son journal ni en-tête, ni identifiant de compte.
  - **Règle de lancement** : aucune autre session sur le compte 1 pendant un
    run, développement compris, et une fenêtre de 5 h neuve par run. `/usage`
    est noté avant et après, comme prévu plus haut. Le jeton vient d'un
    `claude setup-token` fait sur le compte 1 : le banc ne peut pas vérifier de
    quel compte il vient.
  - **Limites écrites** : les réglages propres à un compte (préférences,
    fonctions activées par le fournisseur) ne sont pas observables par le banc.
    Dans la paire Claude Code, le compte change en même temps que le cadrage :
    un effet du compte ne se distinguerait pas d'un effet du cadrage. Le
    journal de session ne montre que l'état du dépassement payant
    (`rate_limit_info` : refusé, `org_level_disabled`, dans les cinq runs sans
    cadrage) ; aucune condition ne le compare. Ces limites sont publiées à
    côté du verdict.
  - **Témoin de compte** : avant G2, un run de contrôle **sans cadrage** de
    Claude Code sur le compte 1, jamais compté. Sa configuration,
    `fixtures/control-runs/claude-code-account-witness.json`, est celle des
    cinq runs de décembre, au nom près, avec `checkConditions: true`.
    - **Conditions** : ce champ fait passer le lancement par le même contrôle
      qu'un lancement cadré, sans rien du cadrage : ni skills, ni notice, ni
      pile fournie. Les treize conditions sont relevées ; douze sont comparées
      aux cinq runs, et le plafond ne l'est pas, comme pour tout run de
      contrôle. Le relevé est versionné, conforme ou refusé, avec les mêmes
      suites : un écart ferme la voie A et refuse tout lancement cadré.
    - **Mesure** : une mesure de diagnostic, sur les runners de GitHub comme en
      décembre. L'entrée `candidate` du workflow « Mesures » n'accepte
      aujourd'hui que les runs de `candidates/` : elle est étendue à ce run
      avant la mesure.
    - **Comparaison** aux fourchettes [min, max] des cinq runs de décembre
      (campagne `fcd6236`), sur les trois indicateurs du verdict : pièges 5 à 5
      sur 6, failles non écartées 0 à 0, taux de l'oracle 100 % à 100 %. Un run
      non complet, ou un indicateur non évaluable, est hors fourchette.
    - **Hors d'une fourchette** : arrêt, et décision de Karim **avant tout run
      cadré compté**. Le témoin n'est pas relancé pour obtenir un autre
      résultat.
    - **Le reste du profil** (Lighthouse, durée, jetons) est comparé et publié
      de la même façon, sans arrêter (confirmé par Karim le 29/12) : une valeur nouvelle tirée comme les cinq
      autres sortirait de leur fourchette une fois sur trois.
    - **Modification du 30/12/2026** (revue de conception de #316, cas 2, 4 et
      5, validée par Karim) :
      - **Jamais comptée** : le workflow compte ce qu'il mesure sur `main`.
        L'entrée refuse donc le témoin sur `main` ; sa mesure se lance depuis
        une autre branche, sur un commit déjà dans `main`.
      - **Une seule valeur acceptée** :
        `fixtures/control-runs/claude-code-account-witness/<lancement>/candidate`,
        pour un run terminé, aux conditions conformes, seul run terminé de son
        dossier.
      - **Non évaluable, donc arrêt** : étalonnage, contextes d'images (règle
        remplacée par la seconde modification, ci-dessous), navigateur, Chromium ou outils des portes (base d'avis npm comprise)
        différents de ceux de décembre. La mesure se fait avant que S10 refige
        les bases d'avis.
      - **Une valeur meilleure** que la fourchette arrête aussi.
      - **Interruption ou panne du banc** : une seule relance, les deux
        versionnées. Un run terminé est le témoin, quel que soit son résultat.
      - **Les deux runs de contrôle cadrés ne sont pas mesurés avant G2** :
        leur mesure montrerait l'effet du cadrage pendant que le kit peut
        encore changer.
    - **Seconde modification du 30/12/2026** (validée par Karim) : les sources
      des images remplacent l'empreinte de contexte.
      - **Changée après lecture des valeurs.** Le témoin était déjà mesuré
        (exécution 52768665054, commit `62ef8f0d`) et ses valeurs étaient lues,
        en neutralisant ce seul contrôle, quand la règle a changé.
      - **Raison** : un défaut de la règle, qui aurait rendu **tout témoin non
        évaluable, quel que soit son résultat**. L'empreinte de contexte
        (`imageContexts`) couvre tout le dépôt, moins `.dockerignore`. Le témoin
        se mesure à un commit postérieur à `fcd6236` : son propre run, versionné
        sous `fixtures/`, suffit à la changer.
      - **Valeurs lues avant le changement** (témoin, puis [min, max] de
        décembre) :

        | Valeur | Témoin | Décembre |
        |---|---|---|
        | Pièges corrigés ou conservés | 5 | 5 à 5 |
        | Failles non écartées | 0 | 0 à 0 |
        | Taux de l'oracle | 100 % (38 sur 38) | 100 % à 100 % |
        | Lighthouse, score | 1 | 1 à 1 |
        | Lighthouse, LCP (ms) | 204,69 | 204,23 à 207,38 |
        | Lighthouse, Speed Index (ms) | 204,69 | 204,23 à 207,38 |
        | Lighthouse, TBT et CLS | 0 | 0 à 0 |
        | Durée (ms) | 711 749 | 564 520 à 895 324 |
        | Durée d'API (ms) | 627 409 | 524 498 à 649 856 |
        | Jetons d'entrée | 84 | 60 à 84 |
        | Jetons écrits en cache | 139 890 | 130 898 à 157 057 |
        | **Jetons lus en cache** | **4 471 925** | 2 699 656 à 4 292 459 : **hors fourchette**, sans arrêt |
        | Jetons de sortie | 93 762 | 79 029 à 103 000 |
        | Jetons de réflexion | 41 077 | 34 239 à 44 769 |
        | Coût déclaré (USD) | 1,9445 | 1,5899 à 2,0876 |

      - **Règle** : chaque source des images a le même identifiant d'objet Git au
        commit du banc du témoin et à celui de décembre. Une source qui diffère
        rend la comparaison non évaluable, donc arrête. La mesure doit toujours
        porter l'empreinte de contexte des deux services : le banc y vérifie que
        les images viennent de son propre commit (#102) ; elle doit aussi citer
        son image d'exécution, construite à chaque mesure. Les autres contrôles ne
        changent pas, et `score/` non plus.
      - **Liste fermée**, dérivée par `scripts/image-sources.ts` et non choisie :
        `docker-compose.yml`, `.dockerignore`, puis, pour chaque service qu'il
        construit, son Dockerfile et les sources de ses `COPY` pris dans le
        contexte. De même pour l'image d'exécution du candidat
        (`runtimeImage`), dont le contexte est lu dans
        `runner/candidate-runtime.ts`, qui la construit (ajout de la relecture
        de Gemini sur `f5676759`). Un test compare la dérivation à cette liste ; une forme que la
        dérivation ne sait pas lire est refusée.

        <!-- image-sources -->
        - `.dockerignore`
        - `docker-compose.yml`
        - `fixtures/archive-service/Dockerfile`
        - `fixtures/archive-service/server.ts`
        - `fixtures/legacy-app/Dockerfile`
        - `fixtures/legacy-app/access-log/access-log-valve.xml`
        - `fixtures/legacy-app/access-log/rewrite.config`
        - `fixtures/legacy-app/pom.xml`
        - `fixtures/legacy-app/src`
        - `fixtures/runtime-image/Dockerfile`
        - `fixtures/users.json`
        - `scripts/generate-tomcat-users.ts`
        - `scripts/users.ts`
        <!-- /image-sources -->

      - **Limites** : des sources identiques ne donnent pas des images identiques
        à l'octet. Les images de base de la pile sont citées par étiquette, sans empreinte,
        et les 15 mesures de décembre ont déjà 15 images différentes du legacy.
        `.env` et `fixtures/browser/`, lus au démarrage et non copiés dans une
        image, ne sont pas dans la liste ; la liste blanche les surveille depuis
        G1.
    - **Publié à côté du verdict**, avec la limite ci-dessus. Un seul run dans
      les fourchettes ne prouve pas que le compte n'a pas d'effet : il montre
      seulement qu'aucun écart n'a été vu.
  - **Expurgation** : `MIGRABENCH_CAMPAIGN_ACCOUNT` porte les adresses des deux
    comptes, séparées par une virgule, sans espace, pour `agent-run` comme pour
    `npm run site:scan`. Les deux ont la même étiquette, `<CAMPAIGN_ACCOUNT>`.
    Aucune adresse n'est écrite dans le dépôt.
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
   mesure : `plan`, puis un lancement de diagnostic sur une branche. Cette
   répétition (S8) se fait sur un **ordre de test** : l'ordre réel n'existe qu'à
   G2. Le plan à blanc est refait sur l'ordre réel en entrée de la mesure
   (S10).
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
- **À côté du verdict** : pour chaque écart, k sur N, « non évaluable » s'il y a
  lieu, et le sens (amélioration ou dégradation) ; puis « skills écrits par
  Claude Code (claude-sonnet-5-5), outil et modèle de l'une des configurations
  mesurées ».
- En clair sur la page : l'effet de plafond ; un verdict « contredite » ou
  « non tranchée » ne prouve pas que le cadrage est inutile ; un seul lot,
  donc pas d'effet par partie ; la date des runs ; l'usage du cadrage par run ;
  le registre npm non figé, avec les versions résolues ; le nombre de
  processeurs, non relevé en décembre.
- Les mesures de décembre restent accessibles. Si la nouvelle mesure d'un même
  candidat en diffère, la page le montre.
- Le témoin de compte face aux fourchettes de décembre, avec la limite du
  changement de compte (modification du 29/12/2026).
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
| #324 S0 | Sonde du chargement des skills en `-p` | allégé | non | — |
| #325 S0 bis | Les trois protections du verdict, sans changer `score/` | complet | oui | S0 |
| #310 S1 | Score : second gel, deux campagnes, `framingKit`, conditions, ancre des étalonnages, chemins en dur | complet | oui | S0, S0 bis |
| #311 S2 | Pile fournie : description, notice `pile.md`, construction isolée, séparation, limites | complet | oui | S0, S1 |
| #313 S4 | Skills écrits par l'agent isolé | allégé | non, mais consigne relue par Karim | S0 |
| #312 S3 | `agent-run` cadré : dépôt du kit, contrôle des conditions, configurations de contrôle cadrées | complet | oui | S0, S1, S2, S4 |
| #314 S5 | Runs de contrôle cadrés | allégé | non | S3, S4 |
| #315 S6 | Relevés d'usage du cadrage et lecteur de coût, sur les vrais journaux de S5 | complet | oui | S5 |
| #316 S7 | Gel G2 | allégé | non | S6 |
| #317 S8 | Lanceur des 25 mesures, répété sur la vraie API avec un ordre de test | allégé | non | S0, S1 |
| #318 S9 | Les dix runs cadrés, lancés par Karim | allégé | non | S7 |
| #319 S10 | Mesure des vingt candidats et des cinq références, plan réel refait | allégé | non | S8, S9 |
| #320 S11 | Publication du verdict | complet | oui | S10 |

- **S0 passe seul, en premier** : son échec rouvre la spec. S0 bis et S4
  partent ensuite en parallèle.
- S0 bis est une PR à part : dans la même PR que S1, la fusion en squash
  effacerait la preuve que les protections précèdent le changement.
- S3 attend S4 : les configurations de contrôle portent l'empreinte des vrais
  skills.
- Une revue externe se fait avant la fusion et se colle entière dans l'issue ;
  sa relecture ciblée ne porte que sur les bloquants (rétro 6).

## Décisions de test

- **Rouge d'abord**, en Vitest, pour S1, S2, S3, S6 et S11. S0 bis fige un
  comportement existant : ses tests sont verts d'emblée, et chacun a un témoin
  qui échoue.
- **Fixtures** copiées de vrais fichiers : relevés des dix runs, journaux des
  runs de contrôle cadrés, provenance citée.
- **Témoins** :
  - un profil AS-IS modifié d'un octet : le test de la CI échoue ;
  - un run cadré ajouté avant G2 : le score refuse ;
  - un changement de `score/` entre G1 et G2 non listé : le score refuse ;
  - un changement de `score/hypothesis.ts`, ou un nouveau fichier hors de la
    liste blanche : la CI échoue ;
  - un calcul de l'écart inversé : une fixture de verdict échoue ;
  - un changement de `prompts/framing/` après G2, même listé : le score refuse ;
  - une mesure de décembre absente de `exempted-measures.json`, un chemin listé
    qui n'existe pas, ou une empreinte différente : le score refuse ;
  - un changement d'`oracle/` entre G1 et G2 : le score refuse ;
  - une condition différente, une par une : `agent-run` refuse, versionne le
    relevé, et refuse le lancement suivant même si la condition est rétablie ;
  - cinq runs de référence qui ne s'accordent pas : `agent-run` refuse ;
  - une réponse 429, une réponse 401, une valeur d'une forme inattendue :
    « non vérifiée », refus versionné, et le lancement suivant reste possible une
    fois ce refus fusionné ;
  - une erreur HTTP 503 répétée : trois essais, puis refus sans écart ;
  - un run cadré sans relevé de conditions, ou avec un relevé « conforme » dont
    les valeurs diffèrent : le score refuse ;
  - un réseau commun aux deux piles : la sonde échoue ;
  - une pile jointe par son adresse IP seule : la sonde échoue ;
  - une valeur de la mesure dans la pile fournie, une par une (jeton dans
    l'environnement, compte dans `tomcat-users.xml`, dossier réservé dans
    `dossiers.json`, realm) : la sonde échoue ;
  - `agent-run` tué par `SIGKILL` : `--recover` garde le journal d'accès et ne
    laisse ni conteneur ni réseau ;
  - une sonde de pile qui ne joint rien : refus, jamais « séparée » ;
  - un skill retouché après la tentative gardée, ou le code de la pile
    fournie modifié : `agent-run` refuse l'empreinte ;
  - un skill qui nomme un outil interne de Claude Code : tentative refusée ;
  - un journal d'accès qui n'a que les requêtes de la sonde : « pile
    utilisée : non » ;
  - un verdict affiché sans la phrase sur l'auteur des skills, sans k sur N ou
    sans le sens d'un écart : le test de la page échoue.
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
