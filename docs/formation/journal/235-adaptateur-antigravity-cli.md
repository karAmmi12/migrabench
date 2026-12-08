# #235 · Étape 6 · S3. Adaptateur d'Antigravity CLI, run de contrôle et lecteur de coût

## Objectif

La campagne AS-IS compare trois outils, dont Antigravity CLI, l'outil de
Google retenu par l'ADR 0012 à la place de Gemini CLI. `migrabench agent-run`
sait lancer Claude Code (#234) et Codex CLI (#236). Ce ticket lui apprend à
lancer Antigravity : une image à version fixe, l'accès par clé d'API, la
lecture de son journal et la conservation de son journal d'outil. Cette PR
fusionne l'adaptateur **sans lecteurs** : sur décision de Karim, le run de
contrôle se fera derrière la passerelle du banc (#256). Les lecteurs de coût
et de modèle s'écriront ensuite sur ce journal-là, et l'issue reste ouverte
jusque-là.
La suite est venue en deux temps : Gemini 3.5 Flash Lite en modèle
personnalisé (#266, ADR 0013), puis le lecteur de coût, écrit sur le run de
contrôle `20261206T220439Z`, après le gel de #237.

## Notions à connaître

- **Antigravity CLI sans interface** : `agy -p` lance une session non
  interactive ; `--output-format stream-json` écrit un événement JSON par
  ligne, nommé par son champ `event` (`init`, `step_update`, `result`).
  Documentation de l'éditeur : https://antigravity.google/docs/cli/headless
- **Accès par clé d'API** : il faut la variable `GEMINI_API_KEY` **et** le
  réglage `modelProvider: "gemini"` ; la variable seule ne fait rien. La
  connexion d'un compte personnel passe par un navigateur et le trousseau du
  système. Documentation : https://antigravity.google/docs/install
- **Mise à jour automatique** : l'outil se met à jour seul en arrière-plan,
  sauf si `AGY_CLI_DISABLE_AUTO_UPDATE=true`. Documentation :
  https://antigravity.google/docs/cli/troubleshooting
- **Quota de l'API Gemini** : un dépassement rend une erreur
  `429 RESOURCE_EXHAUSTED`, et le quota quotidien se remet à zéro à minuit,
  heure du Pacifique. Documentation : https://aistudio.google.com/docs/rate-limits
- **Sortie d'erreur d'un conteneur** : `agent-run` attache le conteneur de
  l'agent et écrit sa sortie standard dans le journal, sa sortie d'erreur dans
  un fichier de l'hôte. Ce qui part sur la sortie d'erreur quitte donc le
  conteneur au moment où l'outil l'écrit.
- **Zéro omis en proto3** : un champ sans présence explicite n'est pas écrit en
  JSON quand il vaut zéro. Format : https://protobuf.dev/programming-guides/json/ ;
  message `UsageMetadata` :
  https://github.com/googleapis/googleapis/blob/fe631592a02195dc8e308f94aa5c38b289258541/google/ai/generativelanguage/v1beta/generative_service.proto
- **Usage d'une réponse de l'API Gemini** : `promptTokenCount` compte le cache
  lu, et `totalTokenCount` additionne le prompt, les outils du fournisseur, la
  réflexion et les candidats. Documentation :
  https://aistudio.google.com/api-reference/generate-content
- **Correction admise après le gel** : après le commit de gel, `score/` ne
  change que par une correction qui ne s'appuie sur aucun candidat, listée par
  le fichier de campagne (`admittedFixes`, `score/freeze.ts` ; spec 06, « Les
  quatre phases » : `docs/specs/06-campagne-as-is.md`, source du dépôt).

## Ce qui a été construit

- `runner/agents/antigravity-cli.ts` : l'adaptateur. Il passe la seule
  `GEMINI_API_KEY` au conteneur et refuse `AGY_ADC_AUTH` et
  `GOOGLE_GEMINI_BASE_URL` dans le shell. Il refuse l'abonnement, avec le
  constat de la documentation. Sa commande lit le modèle et l'effort dans la
  configuration, coupe les permissions de l'outil et envoie son journal sur
  la sortie d'erreur. Il lit dans le flux le début de session, la réponse du
  modèle et une erreur de quota de l'outil, et dans le journal de l'outil le
  mode d'accès.
- `runner/agents/antigravity-cli/Dockerfile` : l'image, sur la même base que
  celle de Claude Code. Elle télécharge l'archive versionnée 1.5.24 et vérifie
  son sha512. Le binaire `agy` appartient à root.
- `runner/agents/adapter.ts`, `runner/agent-run/outcome.ts`,
  `runner/agent-run/run.ts`, `score/session-models.ts` : un champ optionnel
  `toolLog`. Quand un adaptateur le déclare, `agent-run` passe la sortie
  d'erreur au lecteur de session et la versionne, expurgée, à côté du
  journal (`provenance/tool.log`, cité dans `agent-run.json`).
- `runner/agents/index.ts` : Antigravity CLI rejoint la table des adaptateurs.
- `fixtures/agent-probes/antigravity-cli/` : les sorties brutes d'une sonde
  sans réseau, avec leur provenance (commit, image, heure, commande).
- `fixtures/control-runs/antigravity-cli-development.json` : la configuration
  du futur run de contrôle, sur le kit de celui de Claude Code.
- `docs/campagne-entreprise.md` : la ligne d'Antigravity, la clé payante
  d'une entreprise (même mode d'accès) et le constat sur l'abonnement.
- `tests/runner/agent-run/antigravity-cli.test.ts`,
  `tests/runner/agent-run/run-antigravity.test.ts` : l'adaptateur seul, puis
  `agent-run` de bout en bout sur l'hôte factice, avec le vrai journal de
  l'outil de la sonde.
- `score/cost.ts` : le lecteur de coût d'Antigravity. Les jetons sont la somme
  des requêtes de génération servies en entier au journal de la passerelle ; du
  journal de l'outil ne vient que sa durée déclarée.
- `tests/score/antigravity-real-run.test.ts` : le lecteur de coût et celui du
  modèle sur le vrai journal expurgé du run de contrôle, lu en place.

## Les choix faits et pourquoi

- **Version fixe par l'archive versionnée**, plutôt que le script
  d'installation : le script prend toujours la dernière version du manifeste.
  L'image refait ses étapes, avec l'URL et le sha512 relevés le 04/12.
- **Binaire à root**, en plus de la variable qui coupe la mise à jour
  automatique : l'agent pourrait lancer `agy update` en cours de run. Écarté :
  se fier à la seule variable, qui ne couvre pas une mise à jour demandée.
- **Clé d'API seule** (B3, validé par Karim avec sa condition) : une
  entreprise passe par une clé payante, le même mode avec une autre
  facturation. L'abonnement est refusé : connexion interactive et trousseau,
  impossibles dans le conteneur. Écarté : monter un fichier d'identifiants
  Google Cloud, puisque `agent-run` ne lit un secret que par son nom.
- **`--dangerously-skip-permissions`** : en mode `auto`, l'outil refuse
  certaines actions et sort avec le code 0. L'agent serait bridé par un
  filtre que Claude Code n'a pas. Écarté : le mode `auto` par défaut.
- **Réglages par `--settings`** plutôt que par `settings.json` : rien n'est
  écrit dans le conteneur, et la sonde a montré que le réglage est lu.
- **Journal de l'outil sur la sortie d'erreur** (C2, correction de Karim : le
  journal hors de portée de l'agent). `agy` et les commandes de l'agent ont
  le même utilisateur : un montage où `agy` écrit, l'agent peut le réécrire.
  La sortie d'erreur part vers l'hôte au fil de l'eau ; l'agent peut au plus
  y ajouter des lignes. Écarté : un montage en lecture seule pour l'agent,
  que Unix ne sait pas distinguer d'`agy`.
- **Accès lu dans le journal de l'outil** (B2) : le flux n'en dit rien, mais
  la sonde a trouvé « ChainedAuth: authenticated via gemini_api_key ». Seule
  la première ligne compte, écrite avant tout travail de l'agent. Écarté :
  l'accès « conforme par construction », que la revue avait refusé.
- **Champ `toolLog` dans les fichiers communs** : sans lui, `agent-run` ne
  garde la sortie d'erreur que dans le diagnostic d'une panne. Le changement
  tient en quelques lignes, et la PR est fusionnée vite pour que #256, qui
  touche les mêmes fichiers, rebase derrière.
- **Aucun lecteur de coût ni de modèle** dans cette PR : ils s'écrivent sur
  le vrai journal du run de contrôle (spec, « Lecteurs de journal de coût »),
  et ce run attend la passerelle de #256 (décision de Karim).
- **Jetons lus à la passerelle** (ADR 0013), pas dans le bilan de l'outil :
  l'agent ne peut pas écrire le journal de la passerelle. Le bilan sert de
  confrontation : sur le run de contrôle, il donne les mêmes comptes.
- **Un compte absent ne vaut zéro que si le total le confirme**
  (`totalTokenCount`). Écarté : lire tout champ absent comme zéro.
- **Aucun champ de cache dans tout le run : entrée « non mesurée »**, puisque
  `promptTokenCount` compte le cache. Écarté : prendre le prompt entier pour
  l'entrée.
- **Correction après le gel, avant la phase C** (décision de Karim du 07/12),
  plutôt que des jetons « non mesuré » sur la page : aucun candidat n'existe
  encore, la correction ne peut en suivre aucun.
- **Câblage dans `report/load.ts` laissé à #240** : le rapport ne passe encore
  le journal de la passerelle qu'à un accès local.

## Difficultés rencontrées

- **La documentation ne se recopie pas telle quelle.** L'agent de lecture du
  web ne cite pas plus de 125 caractères d'une page de ce site : les exemples
  JSON du mode sans interface n'ont pas pu être copiés. Résolution : la
  fixture du test unitaire est construite d'après la structure décrite et
  marquée comme telle, puis une sonde sans réseau a donné un vrai flux.
- **Un commit avec une erreur de type.** La commande `npx tsc --noEmit | tail
  -5; git add … && git commit` a commité malgré l'erreur : le `;` après le
  tube ne s'arrête pas sur l'échec de `tsc`. Erreur vue dans la sortie
  (`TS7053` sur `result["status"]`), corrigée par un typage explicite, et le
  commit amendé avant tout push.
- **Un `step_type` non documenté.** Sans réseau, le flux écrit des
  `error_message` à la place d'une réponse. Le lecteur ne compte comme
  réponse qu'un `agent_response` terminé ; un test sur le vrai flux le fixe.
- **L'accès ne figure pas dans le flux** : tel quel, chaque run aurait fini en
  `access-mismatch`. Résolution : la ligne d'authentification du journal de
  l'outil, et le champ `toolLog` pour la donner au lecteur.
- **Le test de Codex listait les adaptateurs connus** : il a échoué à
  l'enregistrement d'Antigravity. La liste attendue compte maintenant les
  trois outils.
- **Push refusé après le rebase sur `main`** : la branche déjà poussée avait
  divergé. Repoussée avec `--force-with-lease`, sans PR ouverte à ce moment.
- **Un commit cité qui n'existe plus.** Le plan de test de la PR citait la
  sonde au commit d'avant le rebase ; le contrôle « Fiche de formation » l'a
  refusé (« ce commit n'existe pas dans le dépôt »). La sonde a été refaite au
  dernier commit, arbre propre, et le README de la sonde nomme le commit
  réécrit et son équivalent.
- **Une preuve prise sur un arbre modifié.** `npm test` avait été lancé avant
  le commit qu'il prétendait prouver. Relancé sur le commit, arbre propre :
  un passage a montré 1 échec sur 2 568, non reproduit sur les quatre
  suivants ; la sortie n'avait pas été gardée, le test n'est pas identifié
  (limite de la PR).
- **Identifiant de conversation laissé en clair** (revue des normes) :
  l'expurgation ne remplaçait que le `session_id` de Claude Code ; le
  `conversation_id` d'Antigravity restait dans le journal et dans le journal
  de l'outil. `sessionIdsOf` reconnaît maintenant les deux, test rouge
  d'abord sur le vrai flux de la sonde.
- **Version citée d'une autre exécution** (revue des normes) : l'adaptateur
  citait `agy --help` de la version 1.5.21 de l'hôte, alors que l'image
  épingle la 1.5.24. Aide relevée à nouveau dans l'image : mêmes options.
- **En-tête de test périmé** (revue des normes) : il disait qu'aucun vrai
  journal n'était versionné, alors que la sonde l'était. Corrigé.
- **Motif de quota trop large** (revue de la spec) : « 429 » seul suffisait ;
  une erreur citant ce nombre pour une autre raison serait passée pour une
  limite d'usage, donc une relance hors budget. Le statut
  `RESOURCE_EXHAUSTED` est maintenant exigé, test rouge d'abord.
- **Valeur sentinelle dans `run.ts`** (revue des normes) : une entrée au nom
  vide servait quand l'adaptateur n'a pas de journal d'outil. Remplacée par
  un ajout conditionnel.
- **Le lecteur de coût manquait au gel.** Il était prévu sur #235 avant #237,
  le gel est passé sans lui, et la page aurait affiché tous les jetons
  d'Antigravity « non mesuré ». Trouvé à la revue de conception de #240, en
  lisant `READERS` dans `score/cost.ts`. Résolu par cette correction admise.
- **Une sonde non versionnée citée comme preuve** (revue des normes de #266) :
  les citations renvoient maintenant à la sonde versionnée, rejouée avec le
  témoin manquant.
- **Un coût estimé annoncé par la sonde réseau** (revue des normes de #266) :
  retiré.
- **Gemini CLI resté dans la chaîne de repli de la spec** (revue de la spec de
  #266) : retiré, et la gamme plus basse écrite.
- **Une sonde réseau qui ne vérifiait ni le 200 ni l'effort** (revue de la spec
  de #266) : elle les exige maintenant.
- **Un test du journal absent qui lisait le journal** : passer `undefined` à un
  paramètre qui a une valeur par défaut reprend cette valeur. Le test a échoué
  à la première exécution verte ; l'absence se dit `null`.
- **Deux relevés de jetons qui ne concordent pas.** Sur le run Hydrogen du
  05/12, AI Studio donne 685 106 jetons en entrée et 19 875 en sortie ; la
  passerelle `promptTokenCount` 741 192, `candidatesTokenCount` 3 634 et
  `thoughtsTokenCount` 47 915 (relevé de Karim, ADR 0013). La passerelle est
  retenue ; AI Studio n'est ni versionnable ni découpé par run.

- **Une somme partielle publiée** (revue de #270) : une requête servie sans
  `usage` comptait pour un cache lu de zéro, et `cacheReadTokens` passait de
  1 375 764 à 1 318 932 dans l'essai de la revue. Sans `promptTokenCount` et
  `totalTokenCount` partout, aucun jeton n'est relevé.
- **Une entrée publiée sans son cache** (revue de #270) : le cache lu rejeté,
  l'entrée restait le prompt entier. Elle ne l'est que si le cache lu l'est.
- **Le journal de l'agent effaçait ceux de la passerelle** (revue de #270) :
  une ligne non JSON, ou l'absence d'`init`, rendait tous les jetons « non
  mesuré ». Le journal est lu ligne à ligne et ne touche que la durée.
- **Cohérence vérifiée sur les seuls totaux** (revue de #270) : un cache lu
  supérieur au prompt d'une requête passait. Contrôle requête par requête.
- **Une durée de zéro publiée** (revue de #270) : « non mesuré » désormais.
- **La spec disait la durée d'appel au modèle non exposée** (revue de #270)
  alors que la passerelle la mesure. Phrase corrigée.
- **Des raisons fausses** (revue de #270) : un champ absent était dit « zéro non
  confirmé », et une réflexion à zéro confirmée par les totaux n'était pas
  relevée. Corrigé, avec une raison de plus pour les comptes contradictoires.
- **Un motif non ancré** (revue de #270) : une route citée dans la chaîne de
  requête comptait pour une génération. Le prédicat est partagé avec le
  contrôle du modèle (`score/model-routes.ts`).
- **Des tests qui pouvaient comparer deux vides** (revue de #270) : plusieurs
  attendus étaient le résultat d'un autre appel. Ils sont écrits en toutes
  lettres.

- **Une réflexion publiée sans sa sortie** (relecture ciblée de #272) : avec une
  sortie à zéro, rejetée, `thinkingTokens` sortait à 0. Elle ne se relève
  qu'avec la sortie.
- **Un détail de cache sans son compte lu comme un zéro** (relecture ciblée de
  #272) : la règle « absent vaut zéro » ne regardait pas `cacheTokensDetails`.
  Cache et entrée sont alors « non mesuré ».
- **Une décision sourcée sur la mauvaise page** (relecture ciblée de #272) : le
  zéro omis vient du `.proto` et du format JSON de proto3, pas de la page
  d'AI Studio, qui reste la source de la composition du total.

## Leçons

- **Une sonde sans réseau, avec une clé factice, donne le vrai format sans
  secret ni quota** : la session s'ouvre, le journal de l'outil nomme l'accès,
  le modèle résolu et l'URL appelée. À faire avant tout run qui consomme un
  quota.
- **« Hors de portée de l'agent » ne s'obtient pas par des droits de fichier
  quand l'outil et l'agent ont le même utilisateur** : il faut un flux qui
  quitte le conteneur au moment où il est écrit. La correction de C2 l'a
  montré.
- **Après une commande de contrôle passée dans un tube, enchaîner par `&&`
  sur une commande qui échoue vraiment**, jamais par `;` : le premier commit
  de l'adaptateur, amendé avant tout push, le montre.

- **Un motif qui décide d'une relance doit être le plus étroit que la
  documentation permet** : un « 429 » isolé aurait donné à une erreur
  ordinaire une relance hors budget. La revue de la spec l'a montré.
- **Chaque nouvel outil apporte ses identifiants à expurger** : la liste de
  l'expurgation se relit à chaque adaptateur, pas seulement les secrets. La
  revue des normes l'a montré avec `conversation_id`.
- **Avant un commit de gel, vérifier chaque livrable attendu dans les chemins
  gelés, pas seulement les tickets qu'on croit finis** : #235 était ouverte et
  son lecteur de coût manquait quand #237 a gelé `score/`.

- **Une règle « absent vaut zéro » se borne d'abord à ce qui rend la réponse
  complète** : sans cela, une réponse sans usage devient une somme de zéros. La
  revue de #270 l'a montré.
- **Un attendu de test s'écrit en valeurs** : « égal à l'autre appel » reste vert
  quand les deux sont vides. La même revue l'a montré.

- **Une valeur qui est une part d'une autre se publie avec elle**, comme
  l'entrée avec le cache lu puis la réflexion avec la sortie : la règle trouvée
  une fois se cherche sur les autres paires. La relecture de #272 l'a montré.

## Vérifier soi-même

```sh
npx vitest run tests/runner/agent-run/antigravity-cli.test.ts tests/runner/agent-run/run-antigravity.test.ts
```

Attendu : les deux fichiers passent, 11 et 4 tests.

```sh
docker build -q -t migrabench-agent-antigravity-cli runner/agents/antigravity-cli
docker run --rm migrabench-agent-antigravity-cli agy --version
docker run --rm migrabench-agent-antigravity-cli agy update
```

Attendu : `1.5.24`, puis
`Error: directory /opt/agy/bin is not fully accessible (readable: true, writable: false)`.

```sh
grep "ChainedAuth" fixtures/agent-probes/antigravity-cli/no-network-20261204/tool.log
```

Attendu : `... ChainedAuth: authenticated via gemini_api_key (effective: gemini_api_key)`.
```sh
npx vitest run tests/score/antigravity-real-run.test.ts
```

Observé au commit `2110c7e`, arbre propre : `Tests  11 passed (11)`.

## Pour aller plus loin

- #256 : la passerelle pour Claude Code et Antigravity. Elle devient la
  source de vérité du modèle pour les trois outils ; le journal de l'outil
  reste un témoin.
- Limite connue : au démarrage, l'outil écrit « Model ID
  gemini-4-hydrogen-high not in local config, defaulting to CCPA ». Rien n'en
  est conclu avant le run de contrôle : si la passerelle voit
  `gemini-4-hydrogen` avec l'effort `high` dans le corps, la déclaration est
  respectée.
- ADR 0012 : pourquoi Antigravity CLI, et le repli sur Gemini CLI.
- Limites connues : un run interrompu compté n'a pas ses jetons
  (`score/tool-profile.ts` ne lui passe pas le journal de la passerelle) ; une
  réponse en 200 coupée avant la fin n'est pas comptée, comme pour Codex.
- Limites connues : la durée déclarée vient de la sortie de l'agent, qui peut
  l'écrire ; elle n'est qu'affichée. Le lecteur ne vérifie pas que l'agent s'est
  arrêté après la ligne `result` (pas de raison `unfinished`, contrairement aux
  deux autres lecteurs).
- Limite connue : l'absence conjointe de `cachedContentTokenCount` et de
  `cacheTokensDetails` est indiscernable d'un cache réellement à zéro, et
  `totalTokenCount` ne peut pas confirmer un cache à zéro.
