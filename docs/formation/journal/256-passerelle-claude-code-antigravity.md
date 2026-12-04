# #256 · Étape 6 · S4 quater. La passerelle du banc pour Claude Code et Antigravity

## Objectif

La campagne AS-IS compare trois outils : ils doivent tourner dans les mêmes
conditions réseau. Le conteneur de Claude Code atteignait encore tous les ports
de l'hôte, et le modèle d'un run se lisait dans un journal que l'agent peut
compléter. Le ticket met les outils derrière la passerelle du banc et fait
d'elle la source de vérité du modèle et de l'effort.

## Notions à connaître

- **Tunnel `CONNECT`** : un client demande à un proxy d'ouvrir une connexion
  qu'il chiffre ensuite lui-même ; le proxy voit l'hôte et le port, jamais le
  modèle ni l'effort.
  [MDN, méthode CONNECT](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Methods/CONNECT)
- **Réseau Docker interne** : un réseau créé avec `--internal` n'a pas de route
  vers l'extérieur ; un conteneur n'en sort que par un autre conteneur aussi
  branché ailleurs.
  [docker network create](https://docs.docker.com/reference/cli/docker/network/create/)
- **Passerelle d'API de modèle** : Claude Code accepte une adresse d'API autre
  que celle d'Anthropic (`ANTHROPIC_BASE_URL`), et certaines de ses fonctions
  changent alors.
  [Claude Code, LLM gateways](https://code.claude.com/docs/en/llm-gateway)
- **Événements envoyés par le serveur** : les API de modèle répondent par un
  flux de lignes `data:` ; la passerelle y lit le modèle qui répond et l'usage.
  [MDN, server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
- **Effort** : le niveau de réflexion demandé au modèle voyage dans le corps de
  la requête (`output_config.effort` chez Anthropic,
  `thinkingConfig.thinkingLevel` chez Gemini).
  [Anthropic, effort](https://platform.claude.com/docs/en/build-with-claude/effort),
  [Gemini, thinking](https://ai.google.dev/gemini-api/docs/thinking)

## Ce qui a été construit

- `runner/agents/gateway/gateway.ts` : le relais vers les API d'Anthropic, de
  Gemini et d'OpenAI. Il pose le secret, contrôle route, champs, modèle, effort,
  outils et contenus, et journalise sans contenu ni en-têtes.
- `runner/agents/{claude-code,antigravity-cli,codex}.ts` : le réseau de chaque
  outil derrière le relais (Codex en mode clé d'API seulement).
- `runner/agent-run/` : le secret va au conteneur de la passerelle, la sonde
  d'isolement essaie les tunnels vers l'API et la télémétrie, et le classement
  d'un lancement lit la passerelle.
- `score/gateway-models.ts`, `score/session-models.ts`,
  `score/configuration.ts` : modèle, effort, substitution et début de session
  lus au journal de la passerelle ; `apiModel` et `servedModels` déclarés ;
  requêtes refusées et témoin affichés en tête du profil d'outil.
- `scripts/probe-relay.ts` : la sonde d'un tour avec le vrai jeton.
- `fixtures/agent-probes/` : cette sonde, les sondes hors réseau avec un faux
  modèle, et les essais sur la vraie pile avec de faux secrets.
- Spec 06 (section « La passerelle pour les trois outils »), `GLOSSARY.md`,
  `docs/campagne-entreprise.md`.

## Les choix faits et pourquoi

Les quatre premiers ont été tranchés par Karim à la revue de conception.

- **Autre modèle ou autre effort demandé** : refusé et compté. Écarté :
  relayer et constater, qui laissait l'agent provoquer une substitution, donc
  une relance sans plafond.
- **Secret dans la passerelle**, valeur factice dans l'agent (écart à la spec).
  Écarté : le secret dans le conteneur de l'agent, qui pouvait le lire.
- **Outils exécutés chez le fournisseur refusés** (écart à la spec). Écarté :
  les laisser passer, Claude et Antigravity auraient eu le web et pas Codex en
  local.
- **Relais minimal, puis sonde avec le vrai jeton**, avant le reste. Écarté :
  tout coder et n'essayer le jeton qu'au run de contrôle.
- **Relais en HTTP par l'adresse de l'API remplacée**. Écarté : l'interception
  TLS, et le tunnel, qui ne montre pas la requête.
- **Substitution seulement sur la réponse du fournisseur** : c'est la seule
  preuve que l'agent ne fabrique pas (règle 7). Le journal de l'outil devient
  un témoin.
- **Un seul mécanisme contre la télémétrie**, la liste de la passerelle, sans
  variable de désactivation propre à un outil ajoutée par ce ticket.
- **Champs relayés d'une liste fermée**, comme pour Ollama (#236) : un champ
  inconnu peut demander un autre modèle ou une autre réflexion. Coût : un champ
  légitime manquant dégrade un run ; le run de contrôle doit le montrer.
- **Codex en clé d'API relayé aussi**, son abonnement ChatGPT laissé en tunnel :
  ses hôtes et son protocole ne sont pas documentés.
- **#235 fusionne sans run de contrôle** (décision de Karim) : la boucle entre
  les deux tickets (pas d'accès relevé sans passerelle) est ainsi coupée ;
  #235 reste ouverte jusqu'à ce que ses lecteurs soient confrontés au journal
  du run de contrôle.

Limites connues :

- Aucun run de contrôle n'a encore tourné derrière le relais ; celui de Claude
  Code est à rejouer. Antigravity et Codex en clé d'API ne sont essayés qu'avec
  de faux secrets.
- La réponse « servie » exige un flux entier : un lancement dont tous les flux
  sont coupés se classe en panne avant l'agent.
- Des requêtes légitimes peuvent être refusées (`countTokens` avec
  `generateContentRequest`, `responseModalities`, `mediaResolution`) ; les
  en-têtes `anthropic-beta` sont relayés sans filtre.
- Des corps volumineux envoyés en même temps, ou un très grand nombre de
  requêtes permises, ne sont pas bornés en mémoire ni au journal.
- La sonde d'isolement d'`agent-run` n'essaie pas le refus d'un autre modèle
  (la sonde d'un tour le fait).
- Codex en local n'affiche pas les comptes de requêtes de la passerelle.

## Difficultés rencontrées

- **Rien ne disait si les outils acceptaient un relais.** Résolution : une sonde
  hors réseau avec un faux modèle, avant la revue de conception, qui a montré
  modèle et effort dans les deux requêtes.
- **Le faux `docker` d'un test attendait sur le conteneur détaché de la
  passerelle** : le test dépassait le délai d'une commande. Résolution : le faux
  rend la main sur `--detach`.
- **#235 touchait quatre fichiers du ticket** pendant son développement.
  Résolution : Karim a demandé d'attendre sa fusion ; le relais Gemini et le
  lecteur de la passerelle ont été écrits dans d'autres fichiers, puis la
  branche rebasée.
- **Le score lisait encore Claude Code dans son journal** : au branchement, 37
  tests ont échoué. Résolution : les tests lisent le journal de la passerelle,
  copié de la sonde réelle.
- **Le fournisseur cite la clé qu'il refuse, masquée par lui** (sonde de Codex
  sur la vraie pile) : l'expurgation ne la reconnaît pas. Résolution : le
  message d'un 401 n'est plus relevé.
- **Une requête pouvait tuer la passerelle** (revue de spec) : un objet
  redéfinissant `toString`, ou un corps très imbriqué, levait une erreur non
  rattrapée ; la panne `gateway-lost` valait alors une relance. Résolution : le
  contrôle d'une requête ne lève plus, il refuse.
- **L'effort de Gemini se contournait** (revue de spec) : un `thinkingLevel` qui
  n'est pas une chaîne passait pour un effort absent. Résolution : refusé,
  comme un `contents` qui n'est pas une liste.
- **Un contenu par URL ou un outil du fournisseur passait** (revue de spec),
  imbriqué dans un document ou déclaré dans un message. Résolution : les blocs
  sont lus à toute profondeur, hors arguments d'un outil.
- **Le contenu par URL passait encore chez Gemini** (relecture ciblée des
  bloquants) : un `parts` donné comme un seul objet, à trois niveaux, n'était
  pas lu ; et la liste des types d'outils refusés dans un message n'en
  connaissait que certains. Résolution : toute autre forme est refusée, comme
  tout type daté dans un message.
- **Une annexe mal déclarée rendait une substitution forgeable** (revue de
  spec) : relevée sur ses seules requêtes refusées, son nom servi restait
  inconnu. Résolution : la spec et la procédure exigent qu'elle soit servie
  dans un run de contrôle avant le premier run compté.
- **Le corps du 401 rendait un fragment de la clé à l'agent** (revue de spec).
  Résolution : l'agent reçoit un corps écrit par la passerelle.
- **`apiModel` était ignoré pour Claude Code et Codex** (revue de spec) : un
  alias déclaré aurait fait tout refuser, hors budget. Résolution : le relais
  attend `apiModel` pour les trois.
- **Le compte des refus se tronquait sans le dire** (revue de spec), et les
  tunnels refusés consommaient la même borne. Résolution : une borne par sorte
  et une ligne `truncated`, relevée par le score.
- **Un journal de passerelle illisible levait au lieu d'être classé**, pour
  Codex en clé d'API (revue de spec). Résolution : `gateway-lost`.
- **Un autre modèle nommé dans un flux OpenAI coupé échappait à la
  substitution** (revue de spec). Résolution : le modèle se lit sur tout
  événement de la réponse.
- **Des preuves ne se retrouvaient pas** (revue des normes) : un commit récrit
  par le rebase, une sonde de Codex non versionnée. Résolution : la
  correspondance des commits est écrite, la sonde rejouée et versionnée.
- **Le glossaire et des commentaires étaient périmés** (revue des normes).
  Résolution : corrigés, avec le terme « Relais du modèle ».

## Leçons

- Un contrôle placé sur le chemin de l'agent est une surface d'attaque : s'il
  peut tomber et que sa chute vaut une relance, l'agent a un tri. Les tests
  d'un contrôle envoient aussi des valeurs hostiles, pas seulement des valeurs
  fausses.
- « Absent » et « d'une forme que je ne lis pas » ne sont pas le même cas : le
  premier peut passer, le second se refuse. La correction d'un contournement
  se vérifie à tous les niveaux du même format : la première ne fermait que le
  niveau signalé.
- Une sonde avec un faux modèle répond à la plupart des questions de conception
  sans quota ; ce qui dépend du fournisseur (un jeton d'abonnement à travers un
  relais) demande une vraie exécution, placée tôt.
- Un secret revient aussi par les réponses : un message d'erreur du fournisseur
  est une sortie à contrôler, que l'expurgation par valeur entière ne couvre
  pas.
- Un chemin de preuve cite un commit qui survit : après un rebase, écrire la
  correspondance tout de suite.

## Vérifier soi-même

Les résultats ci-dessous ont été observés dans la session de #256, sur la
branche avec les corrections de revue de ce commit, avant de le créer.

```sh
npm test -- tests/runner/gateway tests/score/gateway-models.test.ts
```

Observé (avant l'écriture de cette fiche) : `Test Files  6 passed (6)`,
`Tests  110 passed (110)`.

```sh
npm test
```

Observé : `Test Files  183 passed (183)`, `Tests  2678 passed (2678)`.

La sonde d'un tour (consomme un tour sur le compte du jeton, à lancer dans son
propre terminal) :

```sh
node scripts/probe-relay.ts
```

Observé par Karim le 04/12, au commit `0cc2fd8`
(`fixtures/agent-probes/claude-code-relay/20261204T212504Z/`) :
`ok the gateway refuses a tunnel to api.anthropic.com`,
`ok the gateway refuses another model`, `agent exit 0`, deux requêtes
`status 200` dont la réponse nomme `claude-sonnet-5-5`.

## Pour aller plus loin

- Les runs de contrôle des trois outils derrière la passerelle, puis le gel
  (#237) : ils fixent les routes, les champs, les annexes et les noms servis.
- #235 reste ouverte jusqu'à la confrontation de ses lecteurs au vrai journal
  d'Antigravity.
- ADR 0012 pour les outils et les accès ; spec 06, « La passerelle pour les
  trois outils ».
