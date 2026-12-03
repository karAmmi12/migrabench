# #233 · Étape 6 · S1. Configuration 2, modèle substitué, run interrompu, fichier de campagne

## Objectif

La campagne AS-IS va lancer trois outils, N fois chacun. Le score doit pouvoir
vérifier que chaque run mesure bien la configuration déclarée : le bon modèle,
le bon kit, sans run retiré ni ajouté après coup. Ce ticket fixe les formats
que liront `agent-run` (#234) et le score : `configuration/2`, les relevés
`agent-run/1` et `interruption/1`, et le fichier de campagne `campaign/2` avec
le gel des critères. Il doit être fusionné avant ce gel, puisque `score/` ne
change plus ensuite.

## Notions à connaître

- **Ascendance Git** : `git merge-base --is-ancestor A B` dit si A est un
  ancêtre de B. La commande sort avec 0 si oui, 1 si non, et un autre code en
  cas d'erreur. Le score lit « antérieur » dans l'ascendance, jamais dans les
  dates. Documentation : https://git-scm.com/docs/git-merge-base
- **Lignée principale et suppressions dans `git log`** : `--first-parent`
  ne suit que le premier parent d'un commit de fusion ; `-m` affiche aussi
  les fichiers d'un commit de fusion ; `--diff-filter=D` ne garde que les
  suppressions ; `--no-renames` désactive la détection des déplacements.
  Documentation : https://git-scm.com/docs/git-log
- **Flux `stream-json` de Claude Code** : un objet JSON par ligne. L'événement
  `system/init` annonce le modèle de la session ; le flux ne documente aucun
  champ de niveau d'effort. Documentation de l'éditeur :
  https://code.claude.com/docs/en/headless
- **Fil principal et sous-agents** : dans ce flux, une ligne `assistant` d'un
  sous-agent porte un `parent_tool_use_id` ; celle du fil principal le porte
  nul. Relevé sur le vrai journal du candidat d'essai (Claude Code 2.1.332),
  source de référence pour ce ticket faute de page qui le décrive.

## Ce qui a été construit

- `score/session-models.ts` : lit dans le journal le modèle du fil principal,
  les modèles annexes, leurs jetons de sortie et, quand l'outil l'écrit,
  l'effort. Il constate « modèle substitué » en confrontant ces relevés à la
  déclaration. Seul Claude Code a un lecteur.
- `score/configuration.ts` : le format `configuration/2` (modèle, modèles
  annexes permis, effort, accès, kit, runs, runs substitués, relevés), le
  contrôle des relevés `agent-run/1` et `interruption/1`, le rangement des
  interruptions (la première relancée, les suivantes comptées) et des pannes
  du banc, le même kit entre configurations, et l'immuabilité des
  déclarations dans l'historique.
- `score/configuration-git.ts`, `score/freeze-git.ts`, `score/git.ts` : les
  lecteurs Git. Ils donnent les versions d'une configuration, les
  suppressions, ce que chaque run portait au commit qui l'ajoute, et les
  commits qui changent un chemin gelé.
- `score/campaign-file.ts`, `score/freeze.ts` : le format `campaign/2` et le
  contrôle du gel des critères. Celui-ci vérifie les corrections admises, le
  legacy et le kit jamais modifiés, les deux bases d'avis refigées, et les
  mesures abandonnées.
- `score/tool-profile.ts` (`tool-profile/3`) : les compteurs en tête du
  profil, et le run interrompu compté comme run non complet sans mesure.
- `score/hypothesis.ts` : `NoRunRefusal` pour une paire qui nomme une
  configuration sans run, et un refus pour des N différents.
- `report/` : le chargement lit les configurations `configuration/2` et contrôle le
  gel. Les pages affichent « Pas de verdict : configuration sans run ».
  `site/technical.html` est régénéré (`tool-profile/3`).
- `tests/score/` : un fichier de tests par module, et
  `tests/score/agent-records.ts`, qui construit les relevés.
- `GLOSSARY.md` : modèle substitué, panne du banc pendant un run, gel des
  critères, kit, modèle annexe.

## Les choix faits et pourquoi

- **Revue de conception avant le code** (commentaires de #233). Karim a
  validé tous les points avec deux corrections. Pour C1, les modèles annexes
  sont déclarés par la configuration : un autre modèle annexe rend le run
  substitué, sans seuil de part de jetons, puisque tout seuil serait
  arbitraire. Pour C8, une panne du banc exige un motif d'une liste fermée et
  la sortie de son diagnostic, versionnée. Sans cette exigence, l'étiquette
  « bench » suffirait à retirer un mauvais run de N.
- **Le score recalcule la substitution depuis le journal**, au lieu de croire
  la liste `substituted`. Écarté : faire confiance au fichier. Déclarer
  « substitué » un run raté le sortirait de N.
- **L'effort non lu est « non évaluable »**, jamais conforme ni substitué.
  Claude Code ne l'écrit pas (relevé : `per_turn_effort_active: true`, sans
  niveau). Écarté : refuser la configuration, ce qui bloquerait Claude Code.
- **La provenance d'un run est lue au commit qui l'ajoute**, et non au commit
  du banc de la campagne ni dans l'arbre de travail. `provenance/` échappe au
  contrôle des corrections humaines (ADR 0010) : une retouche ultérieure du
  relevé `agent-run.json` ne doit pas changer un compteur.
- **Le journal partiel d'un relevé est facultatif.** Un journal illisible ne
  prouve aucune substitution, et le relevé garde sa cause. Écarté : refuser,
  car une interruption avant le premier échange n'a pas de journal. Le relevé
  consomme alors la relance : il n'y a pas de contournement de N.
- **Pas de nombre global dans le profil** : les remesures et N sont des
  listes, dont la longueur est le compte (`runCountOf`). Le garde-fou « no
  global number » de `tool-profile.test.ts` l'a imposé.
- **Motifs d'une panne du banc** : `docker-unresponsive` (#118) et
  `bench-lock-lost`, d'après « verrou, Docker » dans la spec. #234 les
  produira.
- **Les fixtures des nouveaux formats sont construites**, faute de vrai
  fichier (point I de la revue). Elles sont marquées dans `agent-records.ts`,
  et #234 les remplacera ; un commentaire de #234 le note. Le journal, lui,
  est le vrai journal du candidat d'essai.

## Difficultés rencontrées

- **Un test d'hypothèse sur un outil sans lecteur de journal.** Les tests
  d'hypothèse nomment `gemini-cli`, qui n'a pas de lecteur de modèle (C4 :
  refus). Cause : le seul journal versionné est celui de Claude Code.
  Résolution : chaque configuration est contrôlée comme un run de
  `claude-code`, puis le profil reçoit l'outil nommé, ce qu'un commentaire du
  test explique.
- **Le garde-fou « aucun nombre global » a échoué** sur `n` et
  `header.remeasured`. Résolution : des listes, et `runCountOf`.
- **Le site régénéré différait** (`tool-profile/2` → `tool-profile/3`), et la
  page technique comptait N sur les seuls runs mesurés. Résolution : la page
  utilise `runCountOf`, et le site est régénéré.
- **Bloquant, revue sur l'axe spec : un run substitué rendait la campagne
  invérifiable.** `checkComparable` ne comptait que les runs de N. Un run
  substitué, versionné sous `candidates/`, était donc orphelin, et le verdict
  était refusé dès la première substitution. Correction : un run substitué
  appartient à sa configuration, avec un témoin dans
  `hypothesis.test.ts`.
- **Revue sur l'axe spec : un relevé « bench » forgé passait.** Il suffisait
  que son journal partiel montre un autre modèle : la substitution (C7) était
  examinée avant la cause, le motif et le diagnostic. Correction :
  `checkedRecord` contrôle tout le relevé avant C7, avec un témoin.
- **Revue sur l'axe spec : une fusion qui touche `score/` échappait au
  gel.** `git log --name-only` ne liste aucun fichier pour un commit de
  fusion. Correction : `--first-parent -m`. La fusion porte ce qu'elle
  apporte à la lignée principale, avec un test sur un dépôt jetable.
- **Revue sur l'axe spec : heures d'interruption non contrôlées.** Le tri
  par chaîne suppose une heure ISO en UTC. Correction : le relevé est refusé
  sinon, avec un test.
- **Revue sur l'axe normes : lecteur Git dans un module pur, `git()` copié
  trois fois, en-tête faux.** `freeze.ts` lançait `git`, et
  `declaration-git.ts` se disait le seul lecteur Git. Correction :
  `score/git.ts` est partagé, `freezeHistory` passe dans `freeze-git.ts` et
  l'en-tête est corrigé. Le nouvel `gitOut` ne coupe plus le saut de ligne,
  ce qui a cassé deux tests de `declaration-git` ; `declaration-git.ts`
  coupe lui-même.
- **Revue sur l'axe normes : `stoppedRuns` modifiait le tableau reçu, et
  des types restaient faibles.** Correction : nouvelle liste rendue, type
  `Substitution`, `BenchFailureReason`, et entrées « kit » et « modèle
  annexe » au glossaire.

## Leçons

- **Contrôler la forme d'un relevé avant d'en tirer un classement.** Le
  relevé « bench » forgé est passé parce qu'une règle de classement (C7)
  s'appliquait avant les contrôles de forme.
- **Un nouvel état d'un objet se suit dans tous les contrôles qui
  l'énumèrent.** Le run substitué était bien géré dans la configuration, mais
  oublié dans la liste des propriétaires de l'hypothèse.
- **Les commits de fusion sont muets par défaut dans `git log`.** Tout
  contrôle de « ce qui a changé après X » qui parcourt `main` doit dire
  comment il traite les fusions. ADR 0010 en crée à chaque run.
- **Relever le format sur un vrai journal avant de trancher.** L'absence
  d'effort dans le journal de Claude Code, vue dès la revue de conception, a
  évité de promettre un contrôle impossible.

## Vérifier soi-même

Observé dans la session, sur la branche `feat/233-configuration-2`, arbre des
corrections de revue, avant leur commit.

```sh
npx vitest run --project pure tests/score/session-models.test.ts tests/score/configuration.test.ts tests/score/configuration-history.test.ts tests/score/freeze.test.ts tests/score/hypothesis.test.ts tests/score/tool-profile.test.ts
```

Attendu : `Test Files  6 passed (6)`, `Tests  109 passed (109)`.

```sh
jq -c 'select(.type=="system" and .subtype=="init") | {model, per_turn_effort_active}' fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl
```

Attendu : `{"model":"claude-sonnet-5-5","per_turn_effort_active":true}`. Le
modèle est là, mais aucun niveau d'effort.

```sh
npx vitest run --project pure tests/score/configuration.test.ts -t "witness"
```

Attendu : `Tests  2 passed | 20 skipped (22)`. Ce sont les témoins du modèle
substitué et des deux interruptions.

```sh
npm run --silent migrabench -- report && git diff --stat site
```

Attendu : `site/technical.html` et `site/public.html` écrits, et aucun écart.

## Pour aller plus loin

- #234 : `agent-run` écrit les relevés `agent-run/1` et `interruption/1`,
  dont les fixtures construites seront remplacées par des copies de vrais
  relevés.
- #237 : le gel de la phase B fixe le kit, N, les configurations et
  `hypothesis.json`. La comparaison du N des configurations au N du kit
  reste à faire (limite de F2).
- #240 : la page publique v1 affiche les compteurs en tête du profil et les
  runs interrompus comptés, que les pages ne rendent pas encore.
- Limite : l'auteur d'un relevé ne se prouve pas dans Git. Le diagnostic
  exigé rend un faux relevé « bench » coûteux, pas impossible.
