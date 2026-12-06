# Codex CLI est branché et non mesuré dans la campagne AS-IS

Décision de Karim du 06/12/2026, dans #236. Amende l'ADR 0012. (L'ADR 0013,
pour l'outil de Google, s'écrit dans #235.)

## Constat

Le run de contrôle de Codex avec `gpt-oss:20b` en local a été refusé deux fois
pour la mémoire, la seconde après un redémarrage avec Docker Desktop et
Terminal seuls : `Available memory is 2483093504 bytes, where the
configuration requires 6162665472`. Relevés de Karim sur la machine de 24 Go :
`llama-server`, qui sert le modèle, 14,50 Go au moment du refus ; VM de Docker
8,46 Go plus Docker 1,42 Go, relevés la veille, soit 9,88 Go. Le modèle, la VM
et Docker dépassent à eux seuls la mémoire de la machine.

Les voies gratuites hors de la machine, relevées le 05/12
([commentaire de #236](https://github.com/karAmmi12/migrabench/issues/236#issuecomment-7447600663)) :
chez OpenRouter, 50 requêtes par jour sans achat, un catalogue gratuit qui
change et un code envoyé à des tiers ; les autres voies sont payantes ou hors
de portée d'un run.

## Décision

- **Codex CLI est branché, sans run dans la campagne.** La campagne compte les
  autres outils, avec le même N (ADR 0012). Aucune configuration de Codex
  n'entre dans la campagne : des N différents feraient refuser le verdict.
- **La page publique le dit** : à budget nul, sur une machine de 24 Go, ni le
  quota gratuit ni le modèle local n'ont permis de mesurer un troisième outil.
  Le constat va dans les limites, avec ses preuves : le refus de mémoire
  relevé, les 14,50 Go du modèle, les 9,88 Go de la VM et de Docker. La phrase
  « le prompt et le code ne sont envoyés à aucun service de modèle » pour
  Codex en local disparaît.
- **Un seul run de contrôle hors campagne**, avant #237 puisque `score/` est
  gelé ensuite : Codex avec un petit modèle local, dans le seul but d'écrire
  les lecteurs de coût et de modèle sur un vrai journal et de valider la
  chaîne (passerelle, contrôle de mémoire, journal d'Ollama).
  - Rangé à part (`fixtures/control-runs/codex-cli-off-campaign/`) et déclaré
    `offCampaign` : `agent-run` le refuse en run compté, le score le refuse.
  - Il n'entre ni dans le plafond ni dans N. Le plafond de sécurité de 4 h
    s'applique.
  - **Sa durée et son résultat ne sont jamais comparés aux outils mesurés**,
    ni sur la page ni dans le guide.
- **Modèle de ce run : `qwen3.5:4b`.** Il tient sous la place disponible
  (environ 9 Go au plus, modèle chargé) : 3,3 à 4,0 Go sur disque, contre 6,6
  à 7,6 Go pour `qwen3.5` ([étiquettes](https://ollama.com/library/qwen3.5/tags),
  lues le 05/12) ; sa [page](https://ollama.com/library/qwen3.5:4b) annonce les
  outils et la réflexion, dont Codex a besoin ; son fournisseur n'est ni
  Anthropic ni Google ; gpt-oss n'a pas de taille sous 20b. Son empreinte
  chargée avec 64k de contexte et sa capacité à mener la migration ne sont pas
  mesurées avant ce run.

## Contrôle de mémoire d'un accès local

Le contrôle mesurait après le chargement du modèle, VM de Docker peut-être en
veille, un seuil égal à la limite du conteneur de l'agent, qui est prise dans
la VM ; et le modèle restait chargé après un refus.

- La VM est réveillée avant de mesurer, par un conteneur qui ne fait rien :
  certaines commandes ne la sortent pas de veille
  ([Resource Saver](https://docs.docker.com/desktop/use-desktop/resource-saver/)).
- Le modèle est chargé en dernier avant le verrou du banc, et déchargé après un
  refus ou après le run (`keep_alive: 0`,
  [FAQ d'Ollama](https://docs.ollama.com/faq)). Verrou tenu par un autre outil :
  il reste chargé, ce run-là peut s'en servir.
- Chaque relevé porte la mémoire disponible après le chargement et son plus
  bas pendant l'agent. **Seuil** (`minAvailableMemoryBytes`) : leur écart sur
  un run de contrôle, plus une marge de 1 Gio (1 073 741 824 octets,
  paramètre déclaré). Avant la première mesure, la marge seule.

## Résultat du run hors campagne

Run `20261206T132247Z`, versionné au commit `8b252b9` : 3 h 38 sur un plafond de
4 h, `exitCode` 0, issue `run`. Mémoire disponible (Ollama 0.40.21, VM de
Docker réveillée) : 10 726 916 096 octets après le chargement, 4 790 861 824 au
plus bas pendant le run, soit un écart de 5 936 054 272 ; plus la marge, le seuil
de `fixtures/control-runs/codex-cli-off-campaign.json` est de 7 009 796 096.
Ce seuil est celui de `qwen3.5:4b` : il ne se transporte pas à un autre modèle.
Le journal d'Ollama montre le déchargement à la fin du run (appel
`/api/generate` à 18:00:59, puis « stopping mlx runner subprocess »).

## Options écartées

- **OpenRouter gratuit** : le run mesurerait le quota, et le catalogue peut
  retirer le modèle en pleine campagne.
- **Un petit modèle local dans la campagne** : capacité non mesurée, hors de
  toute gamme, et un run lent allongerait le plafond des trois outils.
- **Un accès payant**, même de quelques centimes : le budget reste nul
  (ADR 0012).

## Limites

- `fixtures/control-runs/codex-cli-as-is.json` reste comme modèle d'accès
  local ; il n'est pas joué.
- La mémoire disponible vient de `vm_stat` : pages libres, inactives,
  spéculatives et purgeables. Le cache de fichiers actif n'y est pas, les pages
  inactives anonymes y sont.
- Le plus bas est relevé toutes les 30 s et à la fin de l'agent.
- Un `agent-run` tué sans rien pouvoir faire laisse le modèle chargé jusqu'à
  `--recover` ou 24 h.
