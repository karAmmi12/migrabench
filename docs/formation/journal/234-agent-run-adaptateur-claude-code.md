# #234 · Étape 6 · S2. migrabench agent-run et adaptateur de Claude Code

## Objectif

La campagne AS-IS lance chaque outil N fois sur la même copie du legacy. Un
run lancé à la main pourrait être choisi, écarté ou relancé après avoir vu sa
sortie, ce que la règle 7 de `PROTOCOL.md` interdit. Ce ticket écrit
`migrabench agent-run` : la seule commande qui lance un agent. Elle impose le
nom du run, prend le verrou du banc, isole l'agent dans un conteneur, et
versionne toujours une issue : un run, un run substitué, une interruption ou
une panne du banc. Il écrit aussi l'adaptateur du premier outil, Claude Code.

## Notions à connaître

- **Limites d'un conteneur** : `docker run --memory` borne la mémoire du
  conteneur ; au-delà, le noyau tue ses processus (OOM). `agent-run` relève
  ce cas dans `oomKilled` et le compte comme un run. Documentation :
  https://docs.docker.com/engine/containers/resource_constraints/
- **Arrêt d'un conteneur** : `docker stop --time N` envoie le signal d'arrêt,
  attend N secondes, puis envoie `SIGKILL`. C'est l'arrêt au plafond.
  Documentation : https://docs.docker.com/reference/cli/docker/container/stop/
- **Claude Code sans interface** : `claude -p` lance une session non
  interactive ; `--output-format stream-json --verbose` écrit un objet JSON
  par ligne, le journal que lit l'adaptateur. Documentation de l'éditeur :
  https://code.claude.com/docs/en/headless
- **Journal de veille de macOS** : `pmset -g log` liste les mises en veille
  de la machine (lignes `Sleep`). `agent-run` y cherche une veille pendant
  l'agent. Source : la page de manuel `man pmset`, et le format relevé sur la
  machine de Karim le 04/12, cité dans `runner/agent-run/plan.ts`.

## Ce qui a été construit

- `runner/agents/adapter.ts`, `runner/agents/claude-code.ts`,
  `runner/agents/claude-code/Dockerfile` : ce qu'un outil fournit au banc
  (image, commande, secrets passés et refusés, leurs étiquettes
  d'expurgation, lecture de la session dans le journal). Claude Code 2.1.332
  est figé dans l'image.
- `runner/agent-run/plan.ts` : les contrôles avant de toucher à la pile
  (prérequis, arbre et `origin/main`, kit, nom imposé `run-NN`, plafond de
  N, version de l'outil, veille).
- `runner/agent-run/outcome.ts` : ce que vaut un lancement, dans un ordre
  fixe (panne détectée par le banc, signal, veille, session jamais ouverte,
  accès différent, limite d'usage avant toute réponse, substitution, run).
- `runner/agent-run/output.ts` : la copie de la livraison (sans
  `node_modules`, `.git` imbriqués ni fichiers de plus de 100 MiB), son
  expurgation, et le journal sans sa dernière ligne coupée.
- `runner/agent-run/run.ts`, `host.ts`, `real-host.ts` : l'orchestration des
  étapes 0 à 9 de la spec, contre un hôte. L'hôte réel parle à Git, GitHub,
  Docker et macOS ; celui des tests (`tests/runner/agent-run/fake-host.ts`)
  note chaque action.
- `runner/cli.ts` : `agent-run <configuration> <run>`, `--control`,
  `--recover`, `--build`.
- `score/configuration.ts`, `score/freeze.ts`, `score/tool-profile.ts` : la
  mesure porte sur `<run>/candidate`, trois nouvelles pannes du banc et
  l'arrêt par la limite d'usage (`stoppedBy`).
- `fixtures/control-runs/` : la configuration de développement et les trois
  runs de contrôle lancés par Karim le 04/12 (un run complet, une
  interruption par Ctrl-C, une panne du banc par verrou supprimé).
  `tests/score/agent-records.ts` copie désormais ces vrais relevés.
- `docs/campagne-entreprise.md` : la procédure d'une entreprise qui lance la
  campagne avec ses propres clés.

## Les choix faits et pourquoi

- **La mesure porte sur `<run>/candidate`** plutôt que sur `<run>` : la
  provenance (journal, relevé, sonde d'isolement) reste à côté de la
  livraison sans entrer dans ce qui est mesuré.
- **Le mode contrôle commite sur la branche courante**, sans branche ni PR
  ni poussée, plutôt que le circuit d'un run compté : un run de contrôle
  n'est jamais compté (A1), et il doit pouvoir se lancer depuis la branche
  du ticket qui le cite.
- **`NO-DELIVERY.txt` quand l'agent ne livre rien**, plutôt qu'un dossier
  vide : Git ne versionne pas de dossier vide, et le run doit laisser une
  trace. Le fichier dit qu'il vient du banc.
- **Refus tant qu'une PR de run est fermée sans fusion**, plutôt que de
  l'ignorer : un run écarté sans relevé serait un run choisi (règle 7).
- **Mémoire du conteneur à 75 % de la VM de Docker**, plutôt qu'aucune
  limite : un agent qui épuise la VM ferait tomber le démon, donc une panne
  du banc sans plafond ; borné, il devient un run compté (C1).
- **La dernière ligne coupée du journal est retirée**, et le relevé le dit
  (`droppedLastLine`), plutôt que de faire échouer la lecture du journal
  d'une interruption.
- **Le premier arrêt détecté l'emporte** (correction de revue) : un signal
  reste une interruption même si la suppression du conteneur rencontre
  ensuite un Docker muet, et une perte du verrou reste une panne même si un
  signal arrive après. Sinon un arrêt changerait de catégorie et de budget.
- **Les étiquettes des secrets et la consigne pour les obtenir vivent dans
  l'adaptateur** (correction de revue), plutôt que dans l'orchestration :
  #235 et #236 ajoutent un outil sans toucher à `run.ts`.

## Difficultés rencontrées

- **Coût d'un lancement mal désigné.** Symptôme : le test du coût
  attendait le dossier du run et recevait `<run>/candidate`. Cause : `cost()`
  désignait le chemin mesuré. Résolution : il désigne le dossier du run.
- **`toMatchObject({ access: undefined })` en échec.** Le test d'une lecture sans
  accès attendait `undefined` sur des clés absentes ; la cause n'a pas été
  approfondie.
  Résolution : comparer la paire `[access, accessSeen]` avec `toEqual`.
- **Deux refus de TypeScript.** Le contenu d'un fichier livré était mal typé
  (TS2322, `let content: Buffer`), et la classe `Aborted` utilisait une
  propriété de paramètre, interdite par `erasableSyntaxOnly` (TS1294 ; champ
  explicite).
- **Garde-fou des appels à Docker.** `tests/docker-timeout.test.ts` refusait
  le `spawn("docker")` du run de l'agent, qui écrit son journal au fil de
  l'eau. Résolution : une échéance propre (plafond, délai d'arrêt, délai
  d'une commande) et une exception nommée, `BOUNDED_ELSEWHERE`.
- **`plan.ts` écrit avec son test, pas en rouge d'abord.** Écart à la règle
  TDD de `CLAUDE.md`, relevé pendant la session ; les autres modules ont eu
  leur test rouge d'abord.
- **« isolationof » signalé par Karim.** Le texte n'existe pas : `od -c` sur
  le diagnostic versionné montre l'espace. Un retour à la ligne du terminal
  collait les deux mots. Rien n'a été corrigé, un relevé versionné ne se
  retouche pas.
- **Interruption reclassée en panne du banc** (revue spec). Après un
  Ctrl-C, si `docker rm --force` dépassait son délai, le run devenait
  `docker-unresponsive`, une panne sans plafond de relance. Correction : le
  premier arrêt détecté l'emporte, avec deux tests.
- **`--recover` impossible après une livraison écrite** (revue normes). Un
  lien symbolique de la livraison faisait échouer la seconde copie
  (`EEXIST`), et l'état restant refusait tout run suivant. Correction :
  `finish` réécrit les dossiers du run de zéro et liste le run une fois ;
  test d'un lancement tué avant son commit.
- **Écriture partielle quand un secret restait** (revue normes). Les
  fichiers précédents étaient déjà écrits. Correction : la vérification se
  fait avant toute écriture.
- **Signal perdu par le `docker run` réel** (revue normes). Une écoute posée
  sur un signal déjà levé ne se déclenche jamais, et le conteneur aurait
  tourné jusqu'au plafond. Correction : suppression immédiate du conteneur,
  testée.
- **Tests manquants** (revue normes) : `held()` du verrou, le chemin
  `docker-unresponsive`, et le comportement du `docker run` de l'agent, que
  seule une expression régulière sur le texte source vérifiait. Correction :
  tests avec un faux `docker` en tête du `PATH`.
- **Test du faux `docker` instable.** Il passait seul et échouait dans la
  suite complète. Cause : 300 ms par commande, trop court sous la charge.
  Résolution : 2 s, sous les 5 s du démon muet simulé.
- **Image et version du journal absentes du relevé** (revue spec, étape 8).
  Correction : le relevé cite l'identifiant de l'image et la version lue
  dans le journal.

## Leçons

- **Une catégorie se fixe au premier fait, pas au dernier.** L'ordre de
  `classify` ne suffisait pas : un effet du nettoyage (le `docker rm` après
  un signal) pouvait produire un second fait plus prioritaire. La revue spec
  l'a montré ; on teste désormais les arrêts qui se suivent.
- **Une étape qu'on peut rejouer doit repartir de zéro.** `finish` est
  rejoué par `--recover` ; écrire par-dessus un état partiel cassait sur un
  lien symbolique. Toute étape rejouable efface ce qu'elle a pu écrire.
- **Un test sur le texte source ne prouve pas un comportement.** Un faux
  binaire en tête du `PATH` éprouve le vrai code, plafond et échéance
  compris.
- **Un délai de test se règle pour la suite chargée**, pas pour le test
  seul : l'instabilité n'est apparue que dans la suite complète.
- **Les vrais relevés d'abord** : copier les relevés des runs de contrôle a
  remplacé les fixtures construites par #233, comme le demandait l'issue.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/runner/agent-run tests/bench-lock.test.ts tests/docker-timeout.test.ts
```

Observé au commit `e252135`, arbre propre : `Test Files  8 passed (8)`,
`Tests  133 passed (133)`.

```sh
jq -c '{k:.outcome.kind,d:.durationMs,e:.exitCode}' fixtures/control-runs/claude-code-development/20261204T134901Z/provenance/agent-run.json
```

Observé : `{"k":"run","d":701334,"e":0}`.

```sh
for f in fixtures/control-runs/claude-code-development/interruptions/*/interruption.json; do jq -c '{c:.cause,s:.signal,b:.bench.reason}' "$f"; done
```

Observé : `{"c":"interrupted","s":"SIGINT","b":null}` puis
`{"c":"bench","s":null,"b":"bench-lock-lost"}`.

`npm test` complet, au commit `b0b4dc0`, arbre propre : `Test Files  161
passed (161)`, `Tests  2336 passed (2336)`.

## Pour aller plus loin

- #235 et #236 : les adaptateurs d'Antigravity CLI et de Codex CLI.
- ADR 0012 : la campagne à budget nul et l'exigence entreprise.
- Limite connue : l'opérateur peut provoquer une panne du banc (verrou
  supprimé, Docker arrêté) après avoir lu la sortie de l'agent, ce qui donne
  une relance sans plafond. C'est conforme à C8 validé ; à reconsidérer.
- Limite connue : les listes de `configuration/2` remplies par `agent-run`
  en mode compté n'ont pas encore de vraie copie (premier run compté, S6).
