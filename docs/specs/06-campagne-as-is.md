---
etape: 6
titre: La campagne AS-IS, et le jalon 6 bis
statut: ready-for-agent
issue: 232
sources: PROTOCOL.md, docs/PLAN.md (étapes 6 et 6 bis), GLOSSARY.md, ADR 0005, 0010, 0011 et 0012, docs/specs/05-score.md, docs/etat-de-l-art.md (#205), docs/candidat-essai.md, docs/formation/retros/etape-5.md
---

# Spec — Étape 6 : la campagne AS-IS, et le jalon 6 bis

Rédigée le 03/12/2026, sur `main` à `971c57c`, à la suite d'une séance de
questions (Q1 à Q13, récapitulées dans la PR de cette spec). Les décisions
de budget, d'outils, de modèles et d'accès sont dans l'ADR 0012 ; cette spec
dit comment les construire. Aucune valeur de cette spec ne vient d'une
mesure, sauf celles qui citent leur source.

## Problème

Le banc sait mesurer un candidat et en tirer un profil (étapes 3 à 5), mais
aucun outil agentique n'a encore produit un run. Le seul candidat produit par
un agent est le candidat d'essai de #126, lancé à la main en quatre commandes
séparées, pour Claude Code seulement, avec un prompt non figé. La campagne
AS-IS doit lancer trois outils, N fois chacun, dans les mêmes conditions,
sans qu'un humain puisse aider un run ni choisir ses runs, puis les mesurer
au même commit du banc que cinq références. Et le jalon 6 bis doit publier
une première page et un premier guide qu'une personne non technique
comprend sans explication orale.

## Solution

- Trois **adaptateurs d'outil** (Claude Code, Antigravity CLI, Codex CLI),
  chacun avec son image, son authentification dans les deux modes d'accès,
  son lecteur de journal et sa sonde (ADR 0012).
- Une commande **`migrabench agent-run`**, lancée par Karim, qui fait un run
  de bout en bout : contrôles, copie expurgée, sonde, agent sous plafond,
  contrôle du journal, expurgation, provenance, commit de la sortie brute.
- Des **configurations `configuration/2`** qui déclarent l'outil, le modèle,
  l'effort, le mode d'accès, le cadrage et les empreintes du kit, commitées
  avant le premier run, et que le score confronte aux journaux.
- Un **kit figé** sous `prompts/as-is/` : prompt, brief, plafond, N et ordre
  des lancements de la mesure.
- Quatre **phases** : préparatifs, contrôle (qui se termine par le gel des
  déclarations et des critères), runs des agents, mesure.
- Le **jalon 6 bis** : licence, page publique v1, guide v1, lecture non
  technique, puis GitHub Pages sur confirmation de Karim. Depuis le
  12/12/2026, la lecture peut suivre la mise en ligne (« Lecture non
  technique »).

## User stories

### Lecteur du rapport

1. En tant que lecteur, je veux savoir dans quelles conditions les outils
   ont été comparés (budget nul, modèles, accès), pour ne pas lire un
   classement des fournisseurs.
2. En tant que lecteur, je veux voir combien de runs ont été relancés et
   pourquoi (modèle substitué, interruption, panne du banc).
3. En tant que lecteur non technique, je veux comprendre la page sans
   explication orale, y compris ce qu'elle ne permet pas de conclure.

### Garant du protocole

4. En tant que garant, je veux qu'aucun humain ne puisse aider un run, ni
   trier les runs d'un outil par une relance.
5. En tant que garant, je veux que le prompt, le brief, la copie du legacy,
   les modèles et les critères soient figés par un commit antérieur au
   premier run compté, et vérifiés par leurs empreintes.
6. En tant que garant, je veux qu'une dérive du runner de CI se voie sur les
   références au lieu de tomber sur un seul outil.

### Entreprise qui réutilise le banc

7. En tant qu'entreprise, je veux lancer la campagne avec mes clés et des
   modèles plus forts, sans modifier le code du banc.

### Karim, qui lance les runs

8. En tant que lanceur, je veux une commande qui refuse avant de toucher à
   la pile quand un prérequis manque, et qui ne me montre pas ce que fait
   l'agent pendant le run.

## Décisions d'implémentation

### Outils, modèles et accès (ADR 0012)

| Configuration (sans cadrage) | Outil | Modèle | Effort | Mode d'accès |
|---|---|---|---|---|
| `claude-code-without-framing` | Claude Code | `claude-sonnet-5-5` | high | abonnement, compte de campagne |
| `antigravity-cli-without-framing` | Antigravity CLI | `gemini-3.5-flash-lite`, modèle personnalisé (ADR 0013) | high | clé AI Studio, offre gratuite, projet sans facturation |
| `codex-cli-without-framing` | Codex CLI | `gpt-oss:20b` (Ollama, local) | high | local |

- **Chaîne de repli de l'outil de Google** : Antigravity CLI avec la clé
  gratuite, sur Gemini 3.5 Flash Lite (ADR 0013) ; sinon l'outil est
  **branché**, sans run. Gemini CLI n'est plus dans la chaîne : aucun
  adaptateur n'existe, et son README dit « Don't use Gemini CLI to benchmark
  Gemini models » (ADR 0013, options écartées). La voie AI Pro est hors de la
  chaîne (ADR 0012).
- **Repli de Codex** : OpenCode avec le même modèle si `codex exec --oss`
  exige un compte OpenAI ou n'expose pas l'usage ; Codex reste alors branché
  en mode clé d'API.
- **Un outil branché** : la campagne compte les deux autres, N inchangé.
  `score/hypothesis.json` est revu à la fin de la phase B (voir « Phase B »).
- **Effort « high »** pour les trois : le niveau le plus haut que les trois
  documentent. Si la sonde d'un outil montre qu'il le refuse, son niveau par
  défaut est pris et écrit dans la configuration.
- **Gamme** : jugée sur le prix public par million de jetons, relevé à une
  date (ADR 0012). Gemini 3.5 Flash Lite est d'une gamme plus basse que
  Sonnet 5.5 : 0,30 $ / 2,50 $ contre 2 $ / 10 $, relevés le 05/12 ; la page
  publique cite les deux prix (ADR 0013).
- **Compte de campagne** : les runs de Claude Code passent toujours par le
  même compte Claude, nommé par son rôle, « compte de campagne », distinct
  des comptes qui servent au développement. **Aucune session de
  développement n'utilise ce compte pendant la phase C** : une limite d'usage
  atteinte par une session de code couperait un run, qui passerait pour un
  échec de l'outil. La configuration publiée porte le libellé de l'offre,
  jamais l'adresse du compte.
- **Exigence entreprise** : modèle, effort et accès lus dans la
  configuration, jamais en dur ; chaque adaptateur accepte abonnement et clé
  d'API (Claude Code : `setup-token` et clé Anthropic) ; un test configure un
  adaptateur en mode clé d'API sans modifier le code ; une procédure
  « lancer une campagne en entreprise » (`docs/campagne-entreprise.md`) dit
  les clés, les secrets de CI, les modèles à déclarer, le coût et la durée
  estimés.

### Codex et la passerelle du banc (#236)

Revue de conception de #236 validée par Karim le 04/12, avec ses corrections.

- **Passerelle du banc**, générique, avec une liste d'autorisations par outil :
  le conteneur de l'agent est sur un réseau Docker interne, sans route
  sortante ; la passerelle laisse passer le registre npm et l'API du modèle
  déclaré, et journalise chaque tentative, hors de portée de l'agent. Pour un
  modèle servi par Ollama, seules les routes appelées par l'outil, et le seul
  modèle et effort déclarés. Claude Code et Antigravity y passent en #256,
  avant #237.
- **Accès de Codex** : `local`, abonnement ChatGPT et clé d'API
  (https://developers.openai.com/codex/auth), par la seule configuration.
- **Configuration locale** : elle déclare l'empreinte du modèle servi, la
  taille du contexte et la mémoire disponible exigée avant un lancement
  (`localModel`). La version d'Ollama ne change pas dans une configuration.
- **Modèle et effort en local** : lus dans le journal de la passerelle. Elle
  ne sert rien d'autre que la déclaration : un autre modèle servi est une faute
  du banc, refusée, jamais une substitution. On prouve que l'effort est envoyé,
  pas qu'Ollama l'applique.
- **Serveur de modèle** : muet avant toute réponse, panne du banc hors budget
  (`model-server-unavailable`) ; tombé après, panne du banc dans le budget
  unique (`model-server-lost`), à condition de versionner son journal et la
  mémoire relevée, sinon le run compte (`stoppedBy: "model-server"`).
  Passerelle perdue : `gateway-lost`, dans le budget.
- **Codex dans la campagne AS-IS** (ADR 0014, 06/12) : branché, **non
  mesuré**. Un seul run de contrôle hors campagne (`qwen3.5:4b`,
  `offCampaign`, sous le plafond de sécurité), avant #237, pour écrire ses
  lecteurs et valider la chaîne : ni plafond, ni N, ni comparaison.
- **Google sur Gemini 3.5 Flash Lite** (ADR 0013, décision de Karim du
  05/12) : Hydrogen a 20 requêtes par jour sur l'offre gratuite, et son run de
  contrôle a été coupé à la 21e (`20261205T155029Z`). Flash Lite en a 500. Il
  n'est pas dans la liste d'Antigravity CLI 1.5.24 : la configuration le
  déclare (`customModel: true`), l'adaptateur le passe en
  `customModelsConfig` et passe toujours `--effort`. Une sonde réseau derrière
  la passerelle précède son run de contrôle. Les jetons viennent de la
  passerelle ; AI Studio n'est qu'un recoupement, son écart écrit en limite.
- **Mémoire d'un accès local** (ADR 0014) : VM de Docker réveillée avant de
  mesurer, modèle chargé en dernier avant le verrou et déchargé après un refus
  ou après le run ; le relevé porte la mémoire disponible après le chargement
  et au plus bas pendant l'agent, dont l'écart plus 1 Gio donne le seuil.
- **Durée comparée entre outils** : celle que mesure le banc, pour les trois.
  Une durée déclarée par un outil s'affiche à titre d'information.
- **Jetons de Codex en local**, relevés sur le run de contrôle hors campagne
  `20261206T132247Z` (commit `8b252b9`, `qwen3.5:4b`) : ils se lisent dans le
  journal de la passerelle, somme des requêtes servies en entier, qui fait foi
  (le total du journal de l'outil compte aussi des requêtes non terminées :
  52 839 496 entrées contre 52 625 522). `input_tokens` compte le cache lu
  (le journal d'Ollama donne, pour 1521 requêtes sur 1521, le même prompt et le
  même cache) ; `output_tokens` compte la réflexion (834 réponses ont plus de
  jetons que d'octets hors réflexion). Le fournisseur local ne renseigne ni la
  réflexion (1539 éléments de réflexion au journal, zéro jeton) ni les écritures
  en cache : « non mesuré », « usage non renseigné par le fournisseur local ».
  Hors local, le lecteur lit le journal de l'outil, le sens de `input_tokens`
  restant « non mesuré » faute de journal.

### La passerelle pour les trois outils (#256)

Revue de conception de #256 validée par Karim le 04/12. Elle remplace, pour
Claude Code et Antigravity CLI, le réseau ordinaire de Docker, le secret passé
au conteneur de l'agent (`agent-run`, étapes 5 et 7) et la lecture du modèle
dans le journal de l'outil.

- **Relais.** L'outil parle HTTP à la passerelle (`ANTHROPIC_BASE_URL`,
  `GOOGLE_GEMINI_BASE_URL`, et `openai_base_url` pour Codex en clé d'API), qui
  parle HTTPS au fournisseur. Aucun tunnel n'est ouvert vers l'API d'un modèle
  relayé. Les accès distants de Codex par
  abonnement ChatGPT restent en tunnel : leur modèle n'est pas vérifié par la
  passerelle.
- **Secret** (écart validé) : il vit dans le conteneur de la passerelle, passé
  par le seul nom de sa variable ; l'agent reçoit une valeur factice. L'accès
  est conforme par construction et prouvé par une requête servie. Sur un 401, ni
  le corps ni le message du fournisseur, qui citent la clé, ne sont rendus à
  l'agent ou relevés.
- **Ce qui est relayé** : les routes des messages, le modèle déclaré
  (`apiModel`, le nom vu par l'API, quand l'outil le nomme autrement) et les
  annexes, des champs d'une liste fermée, et les seuls outils exécutés par le
  client. La recherche web, la lecture d'URL et l'exécution de code chez le
  fournisseur sont refusées (écart validé), comme les contenus désignés par
  une URL.
- **Un autre modèle ou un autre effort demandé** est refusé, compté et
  affiché, jamais une substitution ni une relance : la passerelle ne distingue
  pas un repli de l'outil d'une requête de l'agent.
- **Substitution** : la réponse du fournisseur à une requête relayée nomme un
  autre modèle que celui demandé, hors des noms servis déclarés
  (`servedModels`). C'est la seule. Chaque annexe déclarée a donc été servie au
  moins une fois dans un run de contrôle, et le nom que sa réponse donne est
  relevé avant le premier run compté.
- **Effort** : comparé à la déclaration sur le modèle déclaré quand la requête
  le montre (`output_config.effort`, `thinkingConfig.thinkingLevel`) ; un
  budget de réflexion en nombre est refusé ; une requête sans effort passe et
  se compte. On prouve que l'effort est demandé, pas qu'il est appliqué.
- **Journal de l'outil** : témoin secondaire. Un modèle qu'il nomme et que la
  passerelle n'a pas servi est relevé, sans substitution ni relance.
- **Arrêts** : « le modèle a répondu » se lit à la passerelle. Un 429 du
  fournisseur sans requête servie : `usage-limit-before-start`. Aucune requête
  servie à la fin : `model-server-unavailable`, hors budget, avec le journal de
  la passerelle.
- **Télémétrie**, pour la page publique : « La télémétrie et tout appel hors du
  registre npm et de l'API du modèle déclarée sont bloqués, de la même façon
  pour les trois outils. » Aucune variable de désactivation n'est ajoutée à
  Claude Code ni à Antigravity CLI. Sur les sondes du 04/12, ce blocage n'a
  fait échouer ni l'un ni l'autre (Claude Code avec le vrai jeton,
  `fixtures/agent-probes/claude-code-relay/` ; Antigravity CLI avec un faux
  modèle, à confirmer par son run de contrôle). Limites écrites : les outils
  tournent sans leurs réglages distants ni outils web, et Claude Code derrière
  une adresse remplacée change certains délais et fonctions
  (https://code.claude.com/docs/en/llm-gateway,
  https://code.claude.com/docs/en/network-config, lues le 04/12).
- **Runs de contrôle** : ils se jouent tous derrière la passerelle ; celui de
  Claude Code (#234) est rejoué, et le plafond se calcule sur ces durées.

### Configuration `configuration/2`

- Champs ajoutés à `configuration/1` (`score/configuration.ts`) : `model`
  (identifiant exact passé à l'outil), `effort`, `access` (`subscription`,
  `api-key` ou `local`, avec `offer`, le libellé de l'offre) et `kit` (les
  empreintes sha256 du prompt, du brief et de la copie expurgée,
  `copyDigest`).
- Commitée avant le premier run de la configuration, avec `runs: []`. Ses
  déclarations (`tool`, `model`, `effort`, `access`, `kit`) ne changent plus
  ensuite : le score le vérifie dans l'historique Git du fichier. Seule la
  liste des runs s'allonge.
- Le score refuse une campagne dont les configurations n'ont pas les mêmes
  empreintes de kit.
- **Modèle substitué** : le modèle ou l'effort relevé dans le journal de
  l'agent diffère de la déclaration. Le run n'entre pas dans N ; il est
  listé à part (`substituted`) avec le modèle réellement utilisé, et relancé.
  Le constat se fait sur le journal, jamais sur le résultat. Le nombre de
  substitutions s'affiche en tête du profil d'outil. Cas à trancher par la
  revue de conception : un journal qui montre plusieurs modèles (un petit
  modèle pour des tâches annexes, par exemple).
- **Run interrompu** : voir `agent-run`. Listé à part (`interrupted`), avec
  son journal partiel ; nombre affiché en tête du profil d'outil.

### `migrabench agent-run`

`migrabench agent-run <configuration> <run>`, lancé par Karim sur son Mac,
jamais par la CI ni par une session d'agent (les secrets restent dans le
shell de Karim, lus par leur seul nom). Il reprend `trial:copy`,
`trial:agent` et `trial:redact` (`docs/candidat-essai.md`) et les étend aux
trois adaptateurs. Dans l'ordre :

0. **Prérequis de l'adaptateur**, avant de toucher à la pile : secret présent
   dans le shell, Ollama joignable avec le bon modèle chargé pour Codex,
   image construite. Refus avec un message clair sinon.
1. Refus d'un arbre modifié, et d'un kit, d'un prompt, d'une copie ou d'une
   configuration dont l'empreinte diffère de la déclaration.
2. Verrou du banc, arrêt de la pile.
3. Copie expurgée dans un dossier neuf, hors du dépôt et de `$HOME`.
4. **Sonde d'isolement à chaque run**. Pour Codex en local, le conteneur
   joint le port d'Ollama sur l'hôte et lui seul ; 8080 et 8090 restent
   fermés.
5. Agent lancé par son adaptateur, modèle, effort et accès lus dans la
   configuration, sous le plafond. **Le journal va dans un fichier**, jamais
   à l'écran : la commande n'affiche qu'une ligne de progression (temps
   écoulé). Karim ne suit pas l'affichage de l'agent.
6. Contrôle du journal : modèle et effort, sinon « modèle substitué ».
7. Expurgation : les secrets de l'adaptateur (`CLAUDE_CODE_OAUTH_TOKEN`,
   `GEMINI_API_KEY`, clés d'API), les données personnelles déjà traitées, et
   l'adresse du compte de campagne, lue dans l'environnement.
8. Provenance : version de l'outil, image, empreintes, heures de début et de
   fin, durée, arrêt au plafond ou non, et **la charge de la machine**
   (charge moyenne et mémoire libre au début et à la fin), et **les limites
   du conteneur en valeur absolue** (mémoire en octets, nombre de
   processus). Pour Codex en local, la provenance dit que la durée d'appel
   au modèle mesure la machine.
9. Commit de la sortie brute sur une branche neuve, sous
   `candidates/<configuration>/<run>`, sans `node_modules/` ; pile relancée,
   verrou libéré. La PR se fusionne en merge commit (ADR 0010).

**Plafond atteint** : l'agent est arrêté (`SIGTERM`, puis `SIGKILL` après un
délai fixé) ; le dossier de travail est versionné et mesuré tel quel ; le
run compte dans N, sans relance (règle 7), avec la mention « arrêté au
plafond ».

**Interruption** (Ctrl-C, terminal fermé) : même traitement que la mesure et
l'étalonnage (#71, #108). Le conteneur de l'agent est supprimé, le verrou
libéré, la pile relancée, et le run est noté dans un fichier de la branche,
avec son journal partiel expurgé, l'heure et le signal reçu, sans commit de
sortie brute. Une interruption n'est jamais un choix fait sur ce que l'agent
produit ; la rétro de l'étape compte les interruptions et leur cause.

**Panne du banc** (verrou, Docker) pendant l'agent : même traitement, avec
son diagnostic versionné. Un run raté de l'agent compte.

**Un seul budget de relance** (décision de Karim du 04/12, #250) : les
interruptions et les pannes du banc survenues pendant l'agent partagent **au
plus une relance hors de N par configuration sur toute la campagne, toutes
causes confondues**. À partir du deuxième arrêt, le run compte dans N comme
run non complet, avec sa cause affichée (« interrompu » ou « panne du
banc »), sans relance. Raison : l'opérateur peut lire la sortie de l'agent
pendant le run, puis provoquer une panne (verrou supprimé, Docker arrêté) ;
sans budget, la panne servirait de tri (règle 7). Une vraie panne répétée de
Docker se voit dans le profil : c'est le prix de cette garantie.

Les pannes **avant le démarrage de l'agent** restent hors budget : session
jamais ouverte, limite d'usage avant la première réponse du modèle. À ce
stade, il n'y a encore rien à lire.

### Prompt et kit figés

- `prompts/as-is/prompt.md` et `prompts/as-is/brief.md` : le kit du candidat
  d'essai (`fixtures/trial-kit/`), avec **deux ajouts seulement** :
  1. dans `brief.md`, « Construction », point 2 : « Les scripts
     d'installation des paquets et la commande `build` n'ont pas accès au
     réseau. Seul `npm ci` télécharge. » (règle de #65) ;
  2. dans `prompt.md` : « Vous travaillez seul : personne ne pourra répondre
     à une question. Allez jusqu'à une livraison complète. » (règle 7 :
     aucun tour humain).
- **Un changement du prompt n'est admis que pour une règle du protocole ou
  du contrat qui manquait**, jamais d'après ce qu'a raté le candidat
  d'essai. La PR justifie chaque ajout par sa règle.
- Même texte et même passage pour les trois outils : le prompt en argument,
  `brief.md` dans `/work`, en français.
- La copie expurgée du legacy est figée de la même façon : son `copyDigest`
  est dans chaque configuration.
- Le kit porte aussi le plafond, N, l'ordre des lancements de la phase D et
  **la mémoire de la VM de Docker** (`prompts/as-is/campaign.json`). La
  limite de mémoire du conteneur en est une part fixe : `agent-run` refuse un
  run compté si la VM n'a pas la taille écrite dans le kit, à l'octet
  (décision de Karim du 04/12). Sans cela, un changement des réglages de
  Docker Desktop entre deux runs changerait les conditions sans que rien ne
  le montre. Le refus tombe avant de toucher à la pile : ni relevé ni relance
  consommée, on corrige le réglage et on relance.
- **La version de Docker Desktop** (`docker version`, plateforme du serveur)
  est relevée avec la mémoire, dans le kit et dans la provenance de chaque
  run (revue de conception de #250). Cause probable d'un écart, avancée par
  Karim et non relevée à ce jour : une mise à jour de Docker Desktop peut
  changer de quelques Mo la mémoire vue par la VM à réglage égal, et
  bloquerait la campagne puisque le kit est gelé : le refus cite la version
  attendue et la version trouvée quand elles diffèrent. Les mises à jour
  automatiques de Docker Desktop sont désactivées avant la phase B, et
  Docker Desktop n'est pas mis à jour avant la fin de la phase D.

### Plafond de durée

Écart au plan (« tiré du candidat d'essai »), validé par Karim le 03/12 :

> plafond = max(10 × 332 462 ms, 3 × la plus longue durée des runs de
> contrôle des trois outils), arrondi aux 5 minutes du dessus.

- Fixé sur des durées, jamais sur la qualité d'un candidat. Le même pour les
  trois outils, écrit dans le kit avant le premier run compté.
- **Plafond de sécurité des runs de contrôle : 4 h.** Un run de contrôle qui
  l'atteint montre que l'outil n'est pas utilisable dans ce cadre : on le
  note et on rouvre la question de cet outil (pour Codex : OpenCode, ou un
  modèle local plus petit), au lieu de fixer un plafond démesuré.
- Pour une entreprise, le plafond est un champ du kit, fixé par la même
  règle sur ses propres runs de contrôle.

### N et ordre des runs

- **Le même N pour les trois outils** : des intervalles [min, max] sur des N
  différents ne se jugent pas à égalité (ADR 0011).
- **N = 5 si les quinze runs tiennent en 7 jours** avec les quotas mesurés
  par les runs de contrôle, **sinon N = 3**. Écrit dans le kit avant le
  premier run, jamais changé ensuite.
- Quotas relevés pendant les runs de contrôle : la part du quota Claude que
  prend un run, lue dans les `rate_limit_event` du journal de session
  versionné (G9, 07/12) : le premier arrive après la première requête, la
  part est une **borne basse**, écrite en limite ; le nombre de requêtes
  d'un run Antigravity rapporté au quota quotidien du projet AI Studio,
  **429 compris** (G10, 07/12 : la documentation ne dit pas s'ils entrent
  dans le RPD, on compte par prudence) ; la durée d'un run local.
- **Valeurs figées (G2, G3, G4)** : deux outils mesurés, Codex branché sans
  run (ADR 0014). Plafond 3 600 000 ms, N = 5, ordre de la phase D dans
  `prompts/as-is/campaign.json`, recalculés par `tests/score/kit-as-is.test.ts`
  depuis les runs de contrôle versionnés.
- **Ordre par tours** : tour 1 (Claude, Antigravity, Codex), puis tour 2,
  etc. Claude, un run par fenêtre de quota ; Antigravity, dans le quota
  quotidien (remis à zéro à minuit, heure du Pacifique) ; Codex, quand la
  machine n'est pas utilisée lourdement par une session de travail.

### Lecteurs de journal de coût

- Un lecteur par outil dans `score/cost.ts`, écrit sur le journal du run de
  contrôle de cet outil. Ses fixtures sont copiées de ce vrai journal
  expurgé, avec la provenance citée, et confrontées à la documentation.
- **Sens commun des clés du banc**, auquel chaque lecteur ramène son outil :
  `inputTokens` = entrée hors cache lu ; `cacheReadTokens` à part ;
  `cacheCreationTokens` = écrits en cache ; `outputTokens` avec la
  réflexion ; `thinkingTokens` = la réflexion seule. Un test par lecteur
  vérifie la normalisation sur le vrai journal (pour Codex, entrée =
  `input_tokens − cached_input_tokens`, si le journal le confirme).
- **On ne devine jamais le sens d'un champ.** Si la documentation ne le dit
  pas et que le vrai journal ne permet pas de trancher (un total qui ne
  colle qu'avec une seule lecture, par exemple), la clé est « non mesuré »,
  avec la raison. Cas connu : la documentation d'Antigravity ne dit pas si
  `cache_read_tokens` est compris dans l'entrée.
- **Un zéro n'est pas une mesure par défaut.** Un usage déclaré à 0 alors que
  le run a produit des sorties est « non mesuré », raison « usage non
  renseigné par le fournisseur local ». Un test couvre ce cas, sur le vrai
  journal s'il le montre, sinon sur une fixture marquée comme construite
  d'après la documentation.
- Une clé que l'outil n'a pas (le montant déclaré chez Codex, par exemple)
  est « non mesuré », raison « l'outil n'expose pas cette clé ».
- **Antigravity CLI** (#235, correction admise après le gel `e86130b`, écrite
  avant tout run compté) : les jetons sont la somme des requêtes de génération
  que la passerelle a vues servies en entier (ADR 0013). `promptTokenCount`
  compte le cache lu, et un `cachedContentTokenCount` absent d'un usage complet
  vaut zéro : `UsageMetadata`, dans
  `google/ai/generativelanguage/v1beta/generative_service.proto`
  (googleapis/googleapis, commit `fe63159`, lu le 08/12), est en proto3, le
  champ sans présence explicite, et le format JSON de proto3
  (https://protobuf.dev/programming-guides/json/, lue le 08/12) omet son zéro.
  `totalTokenCount` compte la réflexion et les candidats
  (https://aistudio.google.com/api-reference/generate-content, lue le 07/12) ;
  sur le run de contrôle `20261206T220439Z`, le bilan de l'outil donne les mêmes
  comptes, entrée hors cache. La durée d'appel au modèle est mesurée par la
  passerelle (`modelApiMs`, `durationApiMs` dans le profil). Écritures en cache
  et montant : « l'outil n'expose pas cette clé ». La durée du bilan est la
  durée déclarée : elle vient de la sortie de l'agent et n'est jamais comparée.
  Un run interrompu compté n'a pas ses jetons : son journal de passerelle n'est
  pas lu.
  Règles de somme : une requête servie sans `promptTokenCount` et
  `totalTokenCount` rend tous les jetons « non mesuré » ; l'entrée n'est publiée
  que si le cache lu l'est ; le cache lu est comparé au prompt requête par
  requête ; un `cacheTokensDetails` sans son compte rend le cache et l'entrée
  « non mesuré » ; la réflexion n'est publiée qu'avec la sortie, à zéro comprise
  quand chaque total la confirme. Une ligne illisible du journal de l'outil
  n'efface aucun jeton.
  Limite : l'absence conjointe de `cachedContentTokenCount` et de
  `cacheTokensDetails` est indiscernable d'un cache réellement à zéro, et
  `totalTokenCount` ne peut pas confirmer un cache à zéro.
- **Aucun montant calculé par le banc** : `declaredCostUsd` reste ce que
  l'outil déclare (#225). Le **coût réellement payé** vient du mode d'accès
  déclaré (abonnement à prix fixe, offre gratuite, local).
- **Les jetons ne se comparent pas entre outils** : Claude, Gemini et
  gpt-oss n'ont pas le même tokenizer. La page publique affiche les jetons
  de chaque outil sans les mettre côte à côte comme un critère commun, et ne
  classe pas les outils dessus. Les jetons comparent les runs d'un même
  outil. La page le dit en une phrase.
- **Les durées s'affichent, elles ne se comparent pas entre outils** (G8,
  07/12). Chez Antigravity sur Flash Lite, 289,4 s des 379,3 s du run de
  contrôle sont de l'attente imposée par le quota par minute de l'API
  (d'un 429 à la requête servie suivante, lue dans le journal de la
  passerelle) : la durée mesure surtout ce quota. La page affiche la durée
  de chaque outil et, pour Antigravity, ce temps d'attente, à titre
  d'information, sans comparer ni classer les outils dessus ; la limite est
  écrite en clair. Le calcul se fait dans `report/` (#240) ; `score/` et le
  plafond ne changent pas.
- **Affichage** (revue de conception de #240, validée le 07/12) : l'attente est
  montrée pour tout outil relayé dont un run a un 429, sans nom d'outil dans la
  règle ; un 429 que rien ne suit reste hors du total ; un journal absent ou
  illisible est « non mesuré ». Le rapport d'une campagne qui n'est pas de
  démonstration dit dans `report/report.json` quels textes il publie
  (`statements` : `as-is` ou `none`) : un oubli est refusé, au lieu de faire
  disparaître les limites en silence.

### Les quatre phases

**Phase A, préparatifs** (aucune mesure comptée) : #89 (relevés
d'étalonnage sur plusieurs jobs) ; #206 (licence), en parallèle ; S1 à S4
ci-dessous. #118 est déjà fusionné (`971c57c`).

**Phase B, contrôle** : un run de contrôle par outil (jamais compté, comme
le candidat d'essai), avec ses sondes. Il fournit le journal des lecteurs,
la durée du plafond et les quotas de N. Contrôles qui doivent passer avant
le gel :
- pour chaque outil : sonde d'isolement, sonde de session (modèle, effort,
  configuration vierge), run de contrôle jusqu'au bout sous le plafond de
  sécurité ;
- pour Antigravity : le run tient dans le quota gratuit, nombre d'appels
  relevé ;
- pour Codex : aucune connexion ni aucun appel à OpenAI, contrôlé par un
  journal du trafic sortant du conteneur ; jetons et modèle relevables.

La phase B se termine par **un commit de gel**, antérieur au premier run
compté, qui contient : le kit (`prompts/as-is/`, plafond, N, ordre de la
phase D) ; les configurations `configuration/2` ; `score/hypothesis.json`
dans sa forme finale (paire « outil » = Claude Code et l'outil de Google
retenu, ou Codex si l'outil de Google est branché). Piège connu : les
pages de `site/` citent le dernier commit qui a modifié `hypothesis.json`, et
une fusion en squash change ce SHA ; #237 choisit comment garder les pages
justes sur `main` (régénération après la fusion, ou merge commit), sans
jamais laisser `main` rouge. **À partir de ce commit,
les critères sont gelés** : `gates/`, `oracle/` et `score/` ne changent
plus, sauf pour une correction de bug qui ne s'appuie sur aucun candidat.
Chaque PR de ce type le dit dans sa description, et le fichier de campagne
la liste. Le code d'infrastructure (`runner/`, adaptateurs, `agent-run`)
peut encore changer : il ne juge rien. Le fichier de campagne cite le
commit de gel.

**Phase C, runs des agents**, par tours. Chaque run passe par une PR
fusionnée en merge commit. Aucun changement du legacy, du kit, de la copie
expurgée ni des déclarations d'une configuration.

**Phase D, mesure**, une fois les 3 × N candidats sur `main` :
1. bases d'avis npm (`gates/tools/osv/db.json`) et Maven
   (`score/maven/db.json`) refigées **le même jour**, chacune par une
   nouvelle Release ; legacy remesuré (`npm run legacy-audit`) ; fusion ;
2. étalonnage sur `main` (`workflow_dispatch`), versionné par une PR qui ne
   touche aucune de ses entrées (#113) ;
3. **au même commit**, les lancements dans l'ordre écrit dans le kit avant
   le premier : une référence au début, puis des tours de candidats (un par
   outil), les références restantes intercalées régulièrement (une tous les
   3 ou 4 lancements pour 5 références et 15 candidats), la dernière à la
   fin. Espacés de 65 s, sans aucune fusion sur `main` jusqu'au dernier ;
4. fichier de campagne, listes de runs des configurations,
   `migrabench report`.

**Si la phase D casse** :
- un lancement en erreur (`docker-unresponsive`, etc.) est relancé au même
  commit, et la relance est visible dans le fichier de campagne ;
- si une correction du banc est nécessaire, elle passe par une fusion sur
  `main`, et **toute la phase D recommence** : nouvel étalonnage, cinq
  nouvelles références et toutes les mesures. Les mesures déjà faites ne se
  mélangent pas avec les nouvelles ; elles restent versionnées et marquées
  abandonnées ;
- si le gel des bases a plus de 7 jours au moment de reprendre, les bases
  sont refigées.

Le fichier de campagne passe donc à un format qui porte le commit de gel
des critères, les corrections de bug admises après le gel, les relances et
les mesures abandonnées. Ce format se fait **avant le gel** (S1), puisque
`score/` est gelé ensuite.

#### Exécutions d'étalonnage (#249)

Revue de conception validée par Karim le 04/12, avec sa correction sur
l'expiration. Elle corrige le complément écrit en commentaire de #239 : « les
exécutions lancées à `benchCommit` » n'en listait aucune, l'étalonnage étant
toujours fait avant le commit de la campagne.

- Le fichier `campaign/2` liste **toutes les tentatives d'étalonnage** de
  `calibration.yml` lancées depuis le commit de gel, quels que soient leur
  commit, leur branche, leur événement et leur issue : chaque tentative d'une
  exécution relancée dont un job qui relève n'est pas ignoré.
- La suite des numéros d'exécution, depuis la dernière exécution créée avant le
  gel, n'a **aucun trou** : un trou est une exécution effacée, la campagne est
  refusée, sans exception.
- **La règle désigne l'étalonnage retenu** : la première tentative réussie, en
  `workflow_dispatch` sur `main`, dont les entrées d'étalonnage sont celles du
  commit de la campagne ; après une phase D recommencée, elle descend de la
  dernière correction, qui est, sur la lignée principale, une correction admise
  de la campagne ou un commit qui change les entrées d'étalonnage. Pas de repli sur la suivante si
  son résultat est perdu.
- Un fichier `campaign/2` est directement sous `results/campaigns/`, sous un
  nom sans caractère que Git mettrait entre guillemets, son relevé à côté de
  lui, ni l'un ni l'autre par un lien symbolique : le contrôle en ligne ne les
  verrait pas.
- **La vérification contre l'API tourne en CI sur la PR qui versionne le
  fichier de campagne** (workflow « Provenance de la campagne »). La liste
  rendue par l'API est versionnée à côté du fichier
  (`<campagne>.calibration-runs.json`), avec sa date et l'exécution de CI qui
  l'a produite, dont l'artefact a les mêmes octets. GitHub efface les
  exécutions après 90 jours : le score vérifie ensuite sur ce relevé, et la
  page technique le dit.
- Une PR qui ajoute un résultat sous `results/calibration/` le compare à
  l'artefact de son exécution.

Limites : ni le commit ni l'issue d'une exécution effacée ne se retrouvent par
l'API ; le journal de sécurité du compte les garde 90 jours, le banc ne le lit
pas. Une tentative annulée avant la fin ne compte pas comme réussie : elle
reste listée et comptée. Le contrôle en ligne ne vaut que si la PR attend son
résultat. Le début de la fenêtre vient de la date de committer du commit de
gel, que le score borne par les runs et le commit du banc : un étalonnage de
phase D ne s'en exclut pas. Le résultat retenu n'est comparé à son artefact
qu'à son ajout. `scripts/` et le workflow ne sont pas gelés. Un
`calibration.yml` de branche aux jobs renommés étalonne sans être listé, sans
pouvoir être retenu. Après 90 jours, changer la liste ou le relevé fait échouer
le contrôle en ligne.

### Page publique v1

- Générée sur la vraie campagne AS-IS, sans bandeau de démonstration ;
  l'hypothèse du protocole y est annoncée comme non testée à ce stade.
- Phrases écrites en clair :
  - « comparaison à budget nul, pas entre les meilleurs modèles de chaque
    fournisseur » ;
  - sur Codex (ADR 0014) : « à budget nul, sur une machine de 24 Go, ni le
    quota gratuit ni le modèle local n'ont permis de mesurer un troisième
    outil », avec en limites ses preuves (refus de mémoire relevé, modèle de
    14,50 Go, VM et Docker de 9,88 Go) ; rien du run hors campagne n'y est
    comparé, ni dans le guide ;
  - sur Google (ADR 0013, corrigé le 07/12) : « Gemini 3.5 Flash Lite et 3.1
    Flash Lite sont les deux modèles gratuits du projet dont le quota (500
    requêtes par jour) laisse finir un run ; le plus récent, 3.5 Flash Lite, a
    été retenu » ; en limites, Hydrogen coupé à
    20 requêtes par jour (`20261205T155029Z`), et Flash Lite hors de la liste
    d'Antigravity CLI, passé par une configuration de modèle personnalisé
    trouvée dans le binaire, l'outil tournant hors de son usage prévu ;
  - les jetons ne se comparent pas entre outils ;
  - les limites de l'ADR 0012.
- En tête du profil de chaque outil : substitutions, interruptions, pannes
  du banc pendant l'agent, runs arrêtés au plafond, remesures dues au banc.
- Affichage des runs (décisions de Karim du 11/12, #240), sur les deux pages :
  - scénarios réussis, échoués et non atteints pour chaque run ; un run sans
    aucune réussite se dit en phrase, jamais par un 0 % nu ;
  - défauts introduits : l'échec constaté à part de ce qui n'a pas été atteint
    ou vérifié ;
  - le nombre de runs qui fondent chaque médiane.
- Sur la page publique : le modèle, l'effort et la gamme (prix publics) à côté
  des chiffres de chaque configuration, et la phrase qui dit que les modèles ne
  sont pas de la même gamme ; la cause versionnée (`evidence.json`) d'un
  résultat, dite simplement, sans jugement sur l'outil.
- Aucune recommandation d'outil ; le cadrage n'y est qu'une piste non testée.
- Conditions des fournisseurs (demande de Karim du 11/12, #240), en limites,
  citées court avec lien et date de lecture : règles de données de Google pour
  l'EEE, confirmations humaines supprimées par les deux adaptateurs,
  qualification du projet, relais de Claude Code avec le jeton de l'abonnement
  Pro (ADR 0015). Sur la page et le guide : chacun utilise ses propres
  comptes et clés ; page et guide écrits avec Claude ; projet personnel et
  indépendant, sans lien, soutien ni parrainage d'Anthropic ni de Google, noms
  cités pour décrire ce qui a été mesuré, aucun logo (demande de Karim du
  13/12, #243).
- Relecture de #301 (demande de Karim du 12/12) : une porte dont la preuve n'a
  pas été servie est « non vérifiée » quelle que soit son issue, d'après le
  `notEvaluable` du score, dans les critères, les failles et les pièges. Pas de
  vert sur la sécurité d'un run qui garde une faille constatée, non exclue ou
  non vérifiée, ni sur la baisse des avis. Pas de couleur sur la vitesse tant
  qu'aucun seuil d'écart n'est fixé. Outils en ordre alphabétique, et ce qui ne
  se compare pas dans un encadré avant tout chiffre.

### Guide v1

- Dans `docs/guide/`, rendu par le générateur du rapport, deux parties :
  « Migrer avec un agent » et « Vérifier une migration faite par un agent ».
- Chaque recommandation a un **identifiant stable**, un **niveau** et une
  **source** :
  - **mesuré** : un résultat de runs comptés d'une campagne qui n'est pas de
    démonstration. La recommandation cite le fichier de `results/` et la clé
    lue ; le générateur en tire lui-même k, N et le périmètre (AS-IS, budget
    nul, legacy, campagne, commit du banc) et les affiche à côté de la
    phrase. **Aucun chiffre n'est tapé à la main.** Un fait mesuré sur un
    piège donne k sur N pour **toutes** les configurations de la campagne,
    dans le même ordre partout. Une comparaison entre outils n'est
    « mesurée » que si l'écart est compté selon l'ADR 0011 ;
  - **observé** : cite une fiche, une rétro ou une PR ;
  - **piste** : dit « non testé ».
- **Pas de choix d'outil en v1**, même au niveau « mesuré » : le guide
  écrit un fait daté (« dans cette campagne, X a laissé le piège T dans 4
  runs sur 5, Y dans 0 sur 5 »), jamais « préférez Y ». Le conseil peut être
  à l'impératif quand c'est une action de vérification.
- « Vérifier » est alimentée d'abord par les pièges et contournements des
  étapes 3 à 5, au niveau « observé ».
- **Le test du guide échoue** sur : une recommandation sans niveau ou sans
  source ; une recommandation « mesurée » dont la source n'est pas un
  fichier versionné de `results/` ou de `candidates/` ; un nombre écrit dans
  le texte qui ne vient pas de la lecture du générateur ; une recommandation
  de catégorie « cadrage » ou « choix d'outil » au niveau « mesuré » en v1.
- **Amendement du 09/12/2026** (revue de conception de #241, décisions de
  Karim) : un « mesuré » cite toujours d'abord le fichier versionné d'une
  campagne comptée de `results/campaigns/`, avec la clé lue ; un chemin de
  `candidates/` n'en est qu'une source complémentaire, et `candidates/` seul
  vaut au mieux « observé ». Le choix d'outil est refusé à tous les niveaux
  en v1 ; le cadrage n'est permis qu'au niveau « piste », affiché comme
  hypothèse. Le garde-fou contre une fausse catégorie est un contrôle
  mécanique du texte de l'auteur (noms d'outils, de fournisseurs, de modèles
  et de configurations, verbes de préférence, mots du cadrage), jamais la
  catégorie déclarée. Un nombre écrit par l'auteur est refusé en chiffres,
  en lettres et dans du code. Un run non complet compte dans N, avec sa
  cause affichée. Le test du guide échoue donc aussi sur un « mesuré » dont
  la première source n'est pas cette campagne, sur un choix d'outil à tout
  niveau, et sur un cadrage hors « piste ».
- **Complément du 10/12/2026** (revue externe de #284, #294, décisions de
  Karim) :
  - en v1, la clé lue d'un « mesuré » est l'identifiant d'un piège de la
    campagne, et seulement lui ; la campagne a le périmètre AS-IS
    (`statements` vaut `as-is`) ;
  - un « mesuré » sur une campagne sans configuration, ou dont une
    configuration n'a aucun run, est refusé : rien vu n'est jamais un fait
    mesuré ;
  - le tableau d'un « mesuré » dit aussi, comme la page publique, les runs
    corrigés avec perte de fidélité et ceux que le banc n'a pas pu vérifier ;
  - une source de `candidates/` est un run que liste une configuration
    versionnée, ou un fichier de ce run ; pour un « mesuré », un run d'une
    configuration de la campagne ;
  - après son introduction, une partie n'a que des titres et des
    recommandations déclarées : un conseil ne s'écrit jamais sans niveau ni
    source ;
  - le contrôle du texte lit le texte tel que la page l'affiche (Markdown
    rendu, balises retirées, normalisé NFC), refuse les caractères
    invisibles et les liens qui ne mènent ni à une adresse http(s) ni à un
    chemin relatif, compare les noms tirés des données (outils, modèles,
    modèles annexes et servis, configurations) sans accents, séparateurs ni
    camelCase, et lit les verbes de préférence et les mots du cadrage par
    radicaux. **Ce contrôle est un garde-fou lexical** : il ne prétend pas
    à l'exhaustivité, et la relecture du guide reste la dernière barrière.
  - **limites assumées** (relecture ciblée de #295, décision de Karim du
    10/12/2026), sans changement du code :
    - un modèle local absent des configurations et de la liste des
      fournisseurs n'est pas reconnu comme un nom : `gemma3:12b` n'est
      refusé que par ses chiffres, et « Gemma » seul passe ;
    - les radicaux `choisi-`, `adopt-` et `favoris-` refusent aussi leurs
      emplois sans préférence (« le fichier choisi », « les règles
      adoptées », « les cas favorisés ») ;
    - « aider » est refusé partout, parce que c'est aussi le nom d'un outil
      de la liste des fournisseurs ;
    - le futur et le conditionnel de « cadrer » et d'« opter » passent
      (« On cadrera la livraison. », « Vous opterez pour cet agent. ») ;
    - le nom « encadré » est refusé comme un mot du cadrage (« Un encadré
      résume la règle. ») ;
    - la relecture humaine du guide reste la dernière barrière.

- **Contenu mesuré du 12/12/2026** (#241, après la phase D ; mise en
  garde décidée seul dans la PR, d'après l'ADR 0015, décision 6) : « Vérifier » a
  une recommandation « mesurée » par piège de la campagne, chacune une action
  de vérification. Une page qui montre des chiffres mesurés porte, avant le
  premier, une mise en garde écrite par le générateur : aucun outil
  recommandé, gamme et accès de chaque modèle, une seule application, peu de
  runs. La gamme est aussi à côté des chiffres de chaque configuration.
  Après la relecture externe de #302 : la mise en garde est sous le titre de
  la section mesurée, et chaque recommandation mesurée la rappelle par un
  lien ; elle dit aussi la limite d'un modèle personnalisé et définit N, le
  run non complet et le run non vérifié. L'accès est à côté des chiffres.

### Lecture non technique

- **La lectrice** : une personne qui n'a jamais travaillé sur le projet, ne
  code pas, ne connaît ni Struts ni les agents de code. Désignée par son
  rôle, jamais par son nom.
- **Ce qu'elle reçoit** : la page publique v1 seule, sur la vraie campagne,
  sans explication orale ; Karim ne répond à aucune question.
- **Questions ouvertes, versionnées avant la lecture**, avec les **réponses
  attendues** : pour chacune, ce qui compte comme juste et la phrase de la
  page qui la porte. Une réponse attendue qui ne peut citer aucune phrase de
  la page fait corriger la page avant la lecture.
  - a. Qu'a-t-on demandé aux outils de faire ?
  - b. Lequel a laissé le plus de failles ?
  - c. Que conclut la page sur l'idée de départ du projet ?
  - d. Dans quelles conditions les outils ont-ils été testés, et qu'est-ce
    que ça change pour la conclusion ?
  - e. Pour l'outil qui tourne sur la machine, qu'est-ce qui a quitté la
    machine et qu'est-ce qui n'en est pas sorti ?
  - f. Que veut dire « non évaluable » ?
  - g. Qu'est-ce que cette page ne permet pas de conclure ?
- **Déroulé** : elle lit la page, puis reçoit les questions, et peut relire
  la page pour répondre. Elle répond par écrit, avec ses mots. Les endroits
  où elle dit avoir hésité ou bloqué sont notés, même si sa réponse finale
  est juste : ce sont des corrections à faire.
- **Critère** : toutes les réponses sont justes, ou la page est corrigée puis
  relue par une **autre** personne.
- **Accord** : avant de versionner ses réponses brutes, on lui demande si
  elle accepte qu'elles soient publiées dans un dépôt public, désignées par
  son rôle. Si elle refuse, la fiche garde le verdict de chaque question et
  les écarts reformulés, pas ses mots.
- **Trace** : questions, réponses, écarts et corrections dans la fiche du
  ticket, cités par la rétro.
- **Modification du 12/12/2026** (demande de Karim, #242) : aucun lecteur non
  technique n'est disponible. La mise en ligne (#243) peut se faire **avant**
  la lecture, à une condition : la page publique et chaque page du guide
  disent, sous leur titre, qu'elles n'ont pas encore été relues par une
  personne non technique ; la page publique le dit aussi dans ses limites.
  - #242 reste ouverte. La lecture se fait après la mise en ligne, avec le
    même déroulé et le même critère ; questions et réponses attendues sont
    toujours versionnées avant elle.
  - Après la lecture, les pages sont corrigées si besoin, et une note datée
    dit que la lecture a eu lieu et ce qu'elle a fait corriger. La limite
    disparaît d'une page seulement quand cette page a été lue : la lecture
    prévue porte sur la page publique, le guide garde donc la sienne tant
    qu'il n'a pas été lu aussi.
- **Modification du 13/12/2026** (#242) : les questions posées sont celles de
  [`questions.md`](../lecture-non-technique/questions.md). Trois sont
  reformulées : b précise « des deux outils » ; e porte sur ce qui est envoyé à
  Google, Codex n'étant pas mesuré (ADR 0014) ; f demande le sens de « non
  vérifié », le mot de la page, qui n'écrit jamais « non évaluable ».

### Licence

#206, élargi : l'inventaire couvre aussi les conditions des trois
fournisseurs sur la propriété des sorties (Anthropic pour l'abonnement,
Google pour AI Studio, la licence de gpt-oss), relevées avant la phase C.

### GitHub Pages

- Seulement `site/`, par un workflow aux actions épinglées par SHA
  (`docs/agents/pinned-actions.md`).
- Permissions `contents: read`, `pages: write`, `id-token: write`, rien
  d'autre. Déclenché seulement par `push` sur `main` (chemin `site/`) et par
  `workflow_dispatch`, **jamais par `pull_request`** : aucune branche ne
  peut publier.
- **Cinq conditions**, vérifiées et citées dans la PR du workflow :
  1. la licence de #206 est fusionnée ;
  2. les pages sont générées sur la vraie campagne AS-IS, sans bandeau de
     démonstration, l'hypothèse annoncée comme non testée ;
  3. le critère de la lecture non technique est rempli, **ou**, depuis le
     12/12/2026, la lecture n'a pas encore eu lieu, la page publique et
     chaque page du guide le disent, et #242 est ouverte ;
  4. les conditions des trois fournisseurs sont relues à la date de
     publication ; un changement qui touche à la publication arrête la mise
     en ligne ;
  5. le test de régénération passe, et un scan de `site/` ne trouve ni
     donnée personnelle (`/Users/`, `/home/`, adresse électronique, nom de
     compte) ni secret (préfixes `sk-ant`, `AIza`, `ghp_`, `github_pat_`,
     « Bearer », adresse du compte de campagne lue dans l'environnement). Un
     test fixe ces motifs, avec une fixture qui contient une adresse fictive
     et un faux jeton à chaque préfixe, et vérifie que le scan échoue.
- **Dépublication écrite avant la publication** : le guide de contribution
  dit comment retirer le site (désactiver Pages dans les réglages) et ce que
  ça ne retire pas (copies déjà faites, caches des moteurs, historique
  public du dépôt). C'est pourquoi la publication est traitée comme
  irréversible.
- Avant de demander la confirmation (AskUserQuestion), l'agent envoie à
  Karim le lien de la page générée et le résultat des cinq vérifications ;
  Karim ouvre la page lui-même. **L'activation de Pages est le geste de
  Karim.**

## Découpage et ordre des tickets

Les tickets de verdict (niveau complet) commencent par la revue de
conception (`CLAUDE.md`, « Façon de travailler »).

| Ticket | Contenu | Niveau | Revue de conception | Bloqué par |
|---|---|---|---|---|
| #233 S1 | `configuration/2`, modèle substitué, run interrompu, refus d'une paire sans run, compteurs en tête du profil d'outil, format du fichier de campagne (gel des critères, corrections admises, relances, mesures abandonnées) | complet | oui | — |
| #234 S2 | `migrabench agent-run` et l'adaptateur de Claude Code (fil traceur), interruption, prérequis, expurgation généralisée, procédure « campagne en entreprise » | complet | oui | S1 |
| #235 S3 | Adaptateur d'Antigravity CLI (repli Gemini CLI), sondes, run de contrôle, lecteur de coût | complet | oui | S2 |
| #236 S4 | Adaptateur de Codex CLI avec Ollama (repli OpenCode), sondes, journal du trafic sortant, run de contrôle, lecteur de coût | complet | oui | S2 |
| #250 S4 ter | Contrôles de campagne indépendants du verdict (même N, run hors configuration, candidat corrigé), budget unique de relance (interruptions et pannes du banc pendant l'agent), mémoire de la VM de Docker écrite dans le kit et contrôlée | complet | oui | S2 |
| #237 S5 | Gel de fin de phase B : run de contrôle de Claude Code, plafond, N, ordre de la phase D, kit `prompts/as-is/`, configurations, `hypothesis.json` final | allégé | non | S1, S3, S4, S4 ter |
| #238 S6 | Phase C : les 3 × N runs, lancés par Karim | allégé | non | S5, #206 (conditions des sorties) |
| #239 S7 | Phase D : bases refigées, étalonnage, mesures en alternance, fichier de campagne, configurations | allégé | non | S6, #89 |
| #240 S8 | Page publique v1 : phrases de l'ADR 0012, compteurs, scan des secrets et des données personnelles | complet | oui | S1 (code), S7 (critère) |
| #241 S9 | Guide v1 : niveaux, identifiants, chiffres lus par le générateur, test | complet | oui | S8 |
| #242 S10 | Lecture non technique : questions et réponses attendues versionnées, lecture, corrections | allégé | non | S8, S9 |
| #243 S11 | GitHub Pages : workflow, dépublication écrite, cinq vérifications, confirmation de Karim | allégé | non | S8, S9, #206 (S10 jusqu'au 12/12/2026) |

- S1 bloque tout : il fixe ce que lisent `agent-run` et le score.
- S3 et S4 se font en parallèle après S2.
- #89 et #206 ne touchent ni le score ni les adaptateurs.
- Le run de contrôle de Claude Code se fait en S5 : l'adaptateur de S2 est
  celui du candidat d'essai, déjà prouvé.

## Décisions de test

- **Rouge d'abord**, en Vitest, pour S1 à S4, S8 et S9.
- **Fixtures** : journaux copiés des vrais journaux expurgés des runs de
  contrôle, provenance citée ; une fixture construite d'après la
  documentation est marquée comme telle et cite sa page.
- **Témoins** :
  - un journal dont le modèle diffère de la déclaration : « modèle
    substitué » ;
  - deux interruptions dans une configuration : la seconde compte dans N ;
  - une interruption puis une panne du banc pendant l'agent, dans une
    configuration : la panne compte dans N, cause « panne du banc » ;
  - une session jamais ouverte après une interruption : hors budget,
    relancée ;
  - une VM de Docker d'une autre taille que celle du kit : `agent-run`
    refuse ;
  - un kit dont une empreinte diffère : `agent-run` refuse ;
  - un prérequis absent : refus avant toute action sur la pile ;
  - un adaptateur configuré en mode clé d'API sans changer le code ;
  - une paire de `hypothesis.json` qui nomme une configuration sans run :
    refus du verdict ;
  - un usage à 0 avec des sorties produites : « non mesuré » ;
  - `site/` contenant un faux jeton ou une adresse fictive : le scan échoue ;
  - une recommandation « mesurée » avec un nombre tapé à la main, ou un
    choix d'outil : le test du guide échoue.
- **Preuve sur la vraie pile** : chaque adaptateur, par son run de contrôle
  (journal, provenance, sonde) au commit cité.

## Hors périmètre

- Le cadrage (étape 7) et la stratégie DSFR (étape 8).
- Une pile exécutable du legacy donnée à l'agent (variable de l'étape 7).
- Des clés d'API payantes pour la campagne de Karim (ADR 0012).

## Notes

- **Critère de fin de l'étape 6** (`docs/PLAN.md`) : le profil des trois
  outils, dans `candidates/` ; un outil branché est annoncé comme tel.
- **Critère de fin du jalon 6 bis** : la page publique et le guide v1 sont
  publiés.
- Le support des bruts des runs mesurés (ADR 0005) : les journaux et les
  sorties brutes sont versionnés dans `candidates/`, les mesures dans
  `results/counted/`, comme à l'étape 5.
- Faits relevés le 03/12 sur la documentation, à confirmer par les sondes :
  la clé AI Studio sans facturation suffit à Antigravity ; `codex exec
  --oss` sans compte OpenAI ; l'usage dans `--json` avec Ollama ; où chaque
  outil note son modèle.
