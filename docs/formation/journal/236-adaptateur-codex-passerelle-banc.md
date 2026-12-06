# #236 · Étape 6 · S4. Adaptateur de Codex CLI avec Ollama, run de contrôle et lecteur de coût

## Objectif

Brancher le troisième outil de la campagne, Codex CLI avec `gpt-oss:20b` servi
en local par Ollama, sans que l'agent puisse atteindre autre chose que ce
qu'on lui déclare. Le run de contrôle et la confirmation du lecteur de coût
sur son journal restent à faire par Karim : le ticket reste ouvert.

## Notions à connaître

- **Réseau Docker interne** : `docker network create --internal` donne un
  réseau sans route sortante.
  [docker network create](https://docs.docker.com/reference/cli/docker/network/create/#internal).
- **API Responses d'Ollama** : `POST /v1/responses`, ajoutée en 0.13.3.
  [Compatibilité OpenAI](https://docs.ollama.com/api/openai-compatibility).
- **Contexte d'un modèle local** : réglé par `OLLAMA_CONTEXT_LENGTH`, au moins
  64k pour Codex.
  [Context length](https://docs.ollama.com/context-length).
- **Accès de Codex** : compte ChatGPT ou clé d'API.
  [Authentication](https://developers.openai.com/codex/auth).
- **Configuration de Codex** : `config.toml` sous `CODEX_HOME`.
  [Référence](https://learn.chatgpt.com/docs/config-file/config-reference.md).

## Ce qui a été construit

- `runner/agents/gateway/` : la passerelle du banc, générique, seul chemin du
  conteneur de l'agent.
- `runner/agents/codex.ts`, `runner/agents/codex/` : l'adaptateur et son image
  (Codex 0.174.0).
- `runner/agent-run/` : passerelle et réseau autour du run, sonde d'isolement
  propre à ce réseau (`isolation.ts`), contrôles du serveur de modèle
  (`model-server.ts`), lecture des fichiers de session (`session-files.ts`).
- `score/` : lecteurs de Codex (modèle, début de session, coût), configuration
  d'un modèle local, pannes du serveur de modèle, durée mesurée par le banc.
- `tests/fixtures/probe236-0.174.0/` : vraies sorties de Codex derrière la
  passerelle.
- Spec 06, `GLOSSARY.md`, `docs/campagne-entreprise.md` (dont la procédure du
  run de contrôle).
- Après le repli du 06/12 (ADR 0014) : `runner/agent-run/` réveille la VM,
  décharge le modèle et relève la mémoire ; `offCampaign` dans
  `score/configuration.ts` ; `fixtures/control-runs/codex-cli-off-campaign*` et
  `scripts/fill-local-model-digest.ts` pour le run hors campagne.
- Après le run hors campagne : `score/cost.ts` lit les jetons de Codex en local
  dans le journal de la passerelle (`CostContext`, raison `no-gateway-log`) ;
  `tests/score/codex-real-run.test.ts` lit en place le vrai journal du run
  (`fixtures/control-runs/codex-cli-off-campaign/20261206T132247Z/`, commit
  `8b252b9`) et son extrait du journal d'Ollama (`ollama-extract.log`, avec sa
  provenance) ; le seuil de mémoire de la configuration hors campagne.

## Les choix faits et pourquoi

- **Une passerelle plutôt qu'une sonde de ports** : `host.docker.internal` mène
  à tous les ports de l'hôte, et l'API d'Ollama sans authentification
  permettrait de supprimer le modèle. Générique (décision de Karim) pour que
  les trois outils finissent dans les mêmes conditions (#256).
- **Le journal de la passerelle fait foi pour le modèle** plutôt que celui de
  l'outil : le flux `--json` de Codex ne nomme ni modèle ni effort, et son
  fichier de session est écrit là où l'agent écrit.
- **Ollama tombé après la première réponse : panne du banc dans le budget**
  (décision de Karim), à condition de son journal et de la mémoire relevée.
  Décidé seul : « tombé » veut dire que le banc le trouve muet pendant l'agent,
  ou qu'il ne génère plus un jeton après lui. Une erreur dont le serveur se
  remet ne vaut pas une relance.
- **Durée comparée mesurée par le banc** (décision de Karim) : Codex n'en
  déclare aucune.
- **Abonnement ChatGPT par `CODEX_ACCESS_TOKEN`** plutôt que par la copie de
  `auth.json` : un secret passé par son nom, comme les autres ; les comptes
  individuels ne sont pas branchés.
- **Corps réécrit et champs d'une liste fermée** à la passerelle plutôt que
  relayés tels quels.
- **Codex branché, non mesuré** (décision de Karim, 06/12). Écartés : un
  modèle gratuit d'OpenRouter (le run mesurerait le quota, le code quitterait
  la machine) et un petit modèle local compté dans N (capacité non mesurée).
- **Charger le modèle en dernier avant le verrou**, plutôt qu'avec les autres
  prérequis : un refus pour une autre raison ne charge rien. Il n'est pas
  déchargé quand le verrou est tenu : l'autre run peut s'en servir.
- **Seuil de mémoire tiré d'un run** : écart entre la mémoire après chargement
  et son plus bas, plus 1 Gio. Écartée : la limite du conteneur de l'agent,
  prise dans la VM.
- **La passerelle fait foi pour les jetons en local.** Écarté : le total du
  journal de l'outil, 52 839 496 entrées contre 52 625 522 pour les 1547
  requêtes servies en entier ; l'écart n'est pas expliqué requête par requête
  (12 requêtes autorisées n'ont pas fini).
- **Lire le vrai journal en place**, plutôt que copier 18 Mo de fixtures : les
  fichiers sont versionnés au commit `8b252b9`, qui reste dans l'historique de
  `main` (fusion en merge commit).
- **Seuil de mémoire** de la configuration hors campagne : 10 726 916 096 −
  4 790 861 824 + 1 073 741 824 = 7 009 796 096. Celle de `gpt-oss:20b` repasse
  à la marge seule : aucune mesure n'existe pour ce modèle.

## Difficultés rencontrées

- Codex sonde `GET /v1/models`, absent de la liste validée : vu au premier
  essai derrière la passerelle (« OSS setup failed »), route ajoutée.
- Codex tente `github.com:443` au démarrage malgré la configuration sans
  télémétrie : refusé par la passerelle.
- Revue spec : un corps portant `model` et `Model` passait la vérification,
  alors qu'Ollama, en Go, lit les noms sans la casse. Corrigé : champs d'une
  liste fermée, corps réécrit, et le score tient pour servi le modèle que le
  serveur nomme.
- Revue spec : les fichiers de session, choisis par l'agent, étaient lus sur
  l'hôte en suivant les liens, et une erreur de lecture aurait fait reprendre
  un run fini comme interrompu. Corrigé : fichiers ordinaires seuls, bornés, et
  la collecte ne lève plus.
- Relecture ciblée : sur un accès distant, un fichier de session supprimé après
  une réponse valait encore une panne du banc, donc une relance. Corrigé : le
  run compte dans N, et le score le refuse comme non évaluable.
- Revue spec : une erreur 500 provoquée puis un code de sortie non nul valaient
  une panne du banc, donc une relance. Corrigé : le banc vérifie que le serveur
  ne génère plus.
- Revue spec : journal de la passerelle sans borne ; adresse d'Ollama distante
  acceptée ; pannes du serveur déclarables sans journal ou hors accès local ;
  run sans requête au modèle déclaré accepté ; effort `default` transmis puis
  jugé ; ancienne ligne « cloud disabled » suffisante. Tous corrigés.
- Revue normes : tableau cassé dans la procédure, compteur de profil manquant
  pour les runs arrêtés par le serveur de modèle, terme « proxy » évité par le
  glossaire. Corrigés.
- Le lancement réel d'`agent-run` a été refusé par le mode automatique de la
  session (il arrête la pile et commite) : non contourné. Les pièces ont été
  éprouvées avec des conteneurs jetables ; l'enchaînement complet ne l'est que
  sur l'hôte factice.
- Les tests d'orchestration d'`agent-run` pour Codex ont été écrits après le
  câblage, non avant.
- Le run de contrôle a été refusé deux fois pour la mémoire. Cause lue dans le
  code : `agent-run` charge lui-même `gpt-oss:20b` (14,50 Go relevés par
  Karim) avant de mesurer, et ne le déchargeait jamais, refus compris.
  Résolution : ADR 0014.
- Le sens de `input_tokens` ne se tranchait pas sur le seul journal de Codex :
  `total_tokens` vaut entrée plus sortie, et le cache lu reste inférieur à
  l'entrée dans les deux lectures. Il s'est tranché sur une source
  indépendante : le journal d'Ollama donne le prompt et le cache de chaque
  requête, identiques à la passerelle pour 1521 requêtes sur 1521.
- Les octets de réflexion et de commande comptés sur tout le run (552 116 et
  985 487) ne disaient rien du sens de `output_tokens`. Il a fallu comparer
  requête par requête : 834 réponses ont plus de jetons que d'octets hors
  réflexion, ce qui est impossible si la réflexion n'était pas comptée.

## Leçons

- Une vérification faite par un langage et une lecture faite par un autre ne
  voient pas le même JSON : réécrire ce qu'on a vérifié.
- Tout fichier qu'un agent écrit et que le banc relit est une entrée hostile.
- Une panne qui vaut une relance doit être constatée par le banc lui-même, pas
  déduite d'une réponse que l'agent peut provoquer.
- Un vrai outil contre un faux serveur montre ses appels réels sans charger de
  modèle.
- Un seuil de prérequis se tire d'une mesure du même objet : emprunter la
  limite d'un conteneur à la VM pour juger la mémoire de la machine désignait
  la mauvaise quantité.
- Un sens de champ se tranche sur une source que l'outil mesuré n'écrit pas
  (ici le journal du serveur de modèle), et au niveau de la requête : les
  totaux d'un run entier laissent les deux lectures possibles.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/runner/gateway tests/runner/agent-run tests/score/codex.test.ts tests/score/codex-configuration.test.ts
```

Attendu : tous les tests réussis (décompte au commit final dans la PR).

Sur Docker Desktop, le 2026-12-04 : depuis un réseau interne, ni
`host.docker.internal`, ni `1.1.1.1`, ni `registry.npmjs.org` ne répondent ;
un conteneur sur le réseau ordinaire atteint un service de l'hôte lié à
`127.0.0.1`. La sonde d'isolement de la passerelle, jouée par les fonctions
d'`agent-run` sur des conteneurs jetables à `56bc8b5`, sort avec le code 0, et
`npm view is-number@7.0.0 version` répond `7.0.0` par la passerelle.

```sh
npm test -- tests/score/codex-real-run.test.ts   # le vrai journal du run hors campagne
git show 8b252b9 --stat | tail -1               # le run, versionné
```

Attendu, observé le 06/12 : `Tests  10 passed (10)`, puis
`52 files changed, 25903 insertions(+)`.

## Pour aller plus loin

- Le run de contrôle de Codex a eu lieu hors campagne (ADR 0014) : ses lecteurs
  sont écrits sur son journal. Un run de `gpt-oss:20b` sur une machine qui le
  tient (`docs/campagne-entreprise.md`, §5) confirmerait le sens des champs pour
  ce modèle.
- #256 : la passerelle pour Claude Code et Antigravity.
- Limite : sur les accès distants, jamais éprouvés, la passerelle ne voit pas
  le contenu des tunnels ; modèle et effort viennent d'un fichier écrit dans le
  conteneur, et la limite d'usage de Codex n'est pas lue.
- Limite de mémoire : 14 Go de modèle et 7,65 Gio de VM sur 24 Gio.
