# #250 · Étape 6 · S4 ter. Contrôles de campagne indépendants du verdict de l'hypothèse

## Objectif

Le verdict de l'hypothèse refusait une paire sans run avant de faire ses
contrôles de campagne : sur la campagne AS-IS, sans configuration avec
cadrage, ces contrôles ne tournaient jamais. Ce ticket les fait tourner sur
toute campagne. Il ajoute deux décisions de Karim du 04/12, prises après
#234 : un seul budget de relance pour les interruptions et les pannes du
banc pendant l'agent, et la VM de Docker figée dans le kit. Le tout touche
`score/`, donc il doit être fusionné avant le gel de #237.

## Notions à connaître

- **Mémoire de la VM de Docker Desktop** : sur macOS, les conteneurs
  tournent dans une machine virtuelle ; `docker info` donne sa mémoire dans
  `MemTotal`, et `docker run --memory` borne un conteneur. Documentation :
  https://docs.docker.com/engine/containers/resource_constraints/ . Valeur
  relevée le 04/12 par une vraie exécution : `8216887296`.
- **Plateforme du serveur Docker** : `docker version` décrit le client et le
  serveur ; le champ `Server.Platform.Name` nomme Docker Desktop et sa
  version. Relevé par une vraie exécution le 04/12 :
  `Docker Desktop 4.55.0 (213807)` (moteur `29.1.3`), source de référence
  faute de page lue pour ce champ.
- **Budget de relance** : un arrêt du run (Ctrl-C, panne du banc) n'est
  relancé hors de N qu'une fois par configuration ; ensuite il compte comme
  run non complet. Sinon un arrêt choisi après avoir lu la sortie de l'agent
  servirait de tri (règle 7 de `PROTOCOL.md`). Source :
  `docs/specs/06-campagne-as-is.md`, « Un seul budget de relance ».

## Ce qui a été construit

- `score/configuration.ts` : les deux listes de motifs de panne
  (`BUDGET_BENCH_FAILURES`, `BEFORE_AGENT_BENCH_FAILURES`), le rangement des
  arrêts par heure (`relaunched`, `counted`), le recontrôle d'une étiquette
  « avant l'agent » sur le journal, les conditions de lancement lues dans
  les relevés, et `inRelaunchBudget`, partagé avec `agent-run`.
- `score/session-models.ts` : `sessionStart`, qui dit si un journal montre
  une session ouverte ou une réponse du modèle.
- `score/tool-profile.ts` : `tool-profile/4`, avec la catégorie non complète
  `bench-failure` et l'en-tête des arrêts (interruptions, pannes avec
  `duringAgent`, budget).
- `score/kit-campaign.ts` : le format `kit-campaign/1` (plafond, N, VM de
  Docker), les limites du conteneur et le refus d'une autre VM.
- `score/campaign-checks.ts` : les contrôles de campagne (même N que le kit,
  aucun run ni relevé hors configuration, aucun candidat corrigé, conditions
  de chaque lancement), appelés par `report/load.ts`.
- `runner/agent-run/` : la VM relevée et contrôlée avant la pile, citée dans
  chaque relevé, et le plafond de N par le budget unique.
- `docs/specs/06-campagne-as-is.md`, `docs/campagne-entreprise.md` : la
  version de Docker Desktop dans le kit, et pas de mise à jour pendant la
  campagne.

## Les choix faits et pourquoi

- **`access-mismatch` dans le budget** (validé par Karim) : l'agent a tourné
  jusqu'au bout et sa sortie était lisible ; c'est le critère.
- **Étiquette « avant l'agent » recontrôlée sur le journal**, plutôt que
  crue : sinon un relevé réétiqueté sortirait un arrêt du budget. Le journal
  est lu ligne à ligne, pour qu'une ligne illisible ne cache pas une session.
- **Deux catégories `interrupted` et `bench-failure`** plutôt qu'une liste
  `stopped` avec un champ de cause : la cause s'affiche par la catégorie, et
  les pages qui parcourent `notComplete` la montrent sans changement.
- **Limite du conteneur gardée en octets** (validé par Karim) : c'est la
  valeur exacte passée à `docker run --memory` ; les Mio ne sont qu'un
  affichage, en #240.
- **VM refusée sur la mémoire seule, à l'octet** : la version de Docker
  Desktop ne fait que nommer la cause probable dans le refus, avec la
  version attendue et la version trouvée (correction de Karim sur C1).
- **Refus de la VM avant la pile**, à la lecture du kit, plutôt qu'au
  lancement du conteneur : il ne laisse ni relevé ni relance consommée.
- **Conditions contrôlées sur les runs en N et les arrêts du budget**, pas
  sur les runs substitués ni les pannes avant l'agent, qui sont hors de N.
- **Les anciens contrôles de `checkComparable` restent** à côté des
  nouveaux : le verdict reste protégé s'il est appelé sans le rapport.

## Difficultés rencontrées

- **Valeur par défaut d'un paramètre de test.** Le test d'une panne sans
  journal échouait : passer `undefined` déclenchait la valeur par défaut
  (le journal réel). Résolution : `null` pour « sans journal ».
- **Rangement différent entre `agent-run` et le score** (revues normes et
  spec). `agent-run` comptait dans N un arrêt dont le journal partiel montre
  une substitution, que le score laisse hors budget : le dernier run aurait
  été refusé, la campagne bloquée sous N. Correction : les deux appellent
  `inRelaunchBudget`, avec un test rouge d'abord.
- **VM lue avant tout refus** (revue normes). Un Docker muet levait une
  erreur brute, même pour un run de contrôle. Correction : refus « Docker
  gives no VM » avant la pile, testé.
- **Commentaire inexact** (revue normes) : `launches` disait inclure les
  runs substitués, ce qui est faux. Commentaire corrigé.
- **Affirmation sur Docker Desktop non sourcée** (revue normes) : « une mise
  à jour change de quelques Mo la mémoire de la VM » n'avait ni
  documentation ni exécution. Elle est maintenant attribuée à Karim, non
  relevée.
- **Nom trompeur et VM écrite trois fois dans les tests** (revue normes) :
  `interrupted` portait aussi des pannes, renommé `countedStops` ; la VM du
  04/12 vient d'une seule constante, `DOCKER_VM_OF_04_12`.
- **Un test écrit après son code** : celui de `campaignRuns`, le passage des
  configurations aux contrôles. Écart à la règle TDD de `CLAUDE.md` ; les
  autres tests ont été rouges d'abord.

## Leçons

- **Une règle qui sert deux côtés s'écrit une fois.** Les listes de motifs
  étaient partagées, pas le rangement : la substitution a fait diverger
  `agent-run` et le score. On partage la fonction, pas seulement les
  données.
- **Une étiquette qui change un budget se vérifie sur ce qu'elle résume.**
  Le motif d'une panne la sortait du budget : le score relit le journal.
- **Un chiffre sur un outil externe cite sa source**, même quand il vient de
  la décision qui fonde le ticket : la revue normes l'a relevé.
- **Une valeur relative n'est pas une condition figée.** 75 % de la VM ne
  dit rien si la VM change ; on fige l'absolu et sa cause probable.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/score tests/report tests/runner/agent-run
```

Observé au commit `de627ee`, sans autre changement que cette fiche non
encore commitée : `Test Files  30 passed (30)`, `Tests  560 passed (560)`.

```sh
docker info --format '{{.MemTotal}}'; docker version --format '{{.Server.Platform.Name}}'
```

Observé le 04/12 : `8216887296` puis `Docker Desktop 4.55.0 (213807)`.

## Pour aller plus loin

- #237 : écrire `prompts/as-is/campaign.json` avec la VM relevée, et lancer
  le run de contrôle qui donnera un vrai relevé avec `docker`.
- #240 : afficher les trois compteurs d'arrêts et la limite en Mio.
- Limite connue : le passage par `report/load.ts` n'a pas de test avec une
  vraie `configuration/2`, faute d'en avoir une.
- `docs/specs/06-campagne-as-is.md`, « Un seul budget de relance ».
