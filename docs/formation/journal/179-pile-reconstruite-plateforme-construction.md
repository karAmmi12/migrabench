# #179 · Outillage · Pile reconstruite par npm test si elle vient d'une autre copie ; plateforme de construction dans l'environnement ; règles de CLAUDE.md

## Objectif

La pile Docker est commune à tous les worktrees : une copie qui ne l'a pas construite voyait ses tests sur la vraie pile échouer, avec un message qui demandait de lancer `npm run stack:up` à la main. `npm test` la reconstruit maintenant lui-même, sous le verrou du banc. Le ticket relève aussi, dans l'environnement de chaque mesure, le système et l'architecture de la plateforme de construction (limite laissée ouverte par #177), et remet en ordre les règles de travail de `CLAUDE.md`.

## Notions à connaître

- **Plateforme d'une image Docker** : une image porte un système (`Os`) et une architecture (`Architecture`), lisibles par `docker image inspect --format`. Le banc les lit sur l'image d'exécution, celle où tourne `npm ci`. [docker image inspect](https://docs.docker.com/reference/cli/docker/image/inspect/)
- **Dépendances optionnelles et plateforme** : npm n'installe pas un paquet optionnel dont les champs `os` ou `cpu` ne conviennent pas à la machine. L'arbre installé, que jugent les portes, dépend donc de la plateforme de construction. [package.json, optionalDependencies](https://docs.npmjs.com/cli/v10/configuring-npm/package-json)
- **Groupe de processus et `detached`** : un enfant lancé avec `detached` devient chef de son propre groupe, que le terminal n'atteint plus avec Ctrl+C ; `process.kill(-pid, signal)` vise tout le groupe. [child_process, options.detached](https://nodejs.org/docs/latest-v22.x/api/child_process.html)
- **Verrou du banc et pile partagée** : voir `shared/bench-lock.ts` (#92) et `oracle/stack-images.ts` (#102), les labels d'empreinte qui disent de quelle copie viennent les images.

## Ce qui a été construit

- `oracle/stack-sync.ts` : `syncStack`, la logique pure (contrôle, reconstruction et message injectés). Pile de cette copie : rien ; autre copie : message, reconstruction, nouveau contrôle ; toute autre erreur : relevée sans reconstruire.
- `scripts/stack-build.ts` : le démarrage de la pile (sel, jeton du navigateur, `docker compose up --build --wait`), extrait de `scripts/stack-up.ts`, que `stack:up` et la resynchronisation partagent.
- `scripts/stack-sync.ts` : lancé par `npm test` sous le verrou, il câble `syncStack` sur `verifyBuiltImages` et `buildStack`. Il ne prend pas le verrou.
- `scripts/test.ts` : lance la resynchronisation, puis Vitest, chacun dans son groupe de processus ; le relais des signaux vise le groupe de la resynchronisation, qui contient `docker compose`.
- `runner/candidate-runtime.ts`, `runner/measure.ts` : `runtimePlatform()` et `environment.buildPlatform` (`os`, `arch`).
- Tests : `tests/stack-sync.test.ts`, `tests/bench-lock.test.ts` (ordre sous le verrou, échec, interruption), `tests/runner/stack-not-from-this-copy.test.ts` (présence de `buildPlatform`) ; les faux `docker` des tests de mesure répondent au nouvel appel.
- `README.md` (section du verrou) et `CLAUDE.md`.

## Les choix faits et pourquoi

- **Contrôle sur les images construites** (`verifyBuiltImages`), pas sur les conteneurs en cours : c'est ce que vérifie une mesure à sa préparation (#102) ; la reconstruction recrée aussi les conteneurs.
- **Resynchronisation dans un script enfant**, pas dans `scripts/test.ts` : ce script reste sans dépendance hors de Node, car ses tests le copient seul dans un dépôt temporaire. Écarté : importer `oracle/stack-images.ts` dans `test.ts`.
- **`buildStack` partagé** avec `stack-up.ts` plutôt que de relancer `npm run stack:up` en sous-processus : `stack:up` prend le verrou et se refuserait, `test.ts` le tenant déjà.
- **Une reconstruction chaque fois que les images diffèrent**, même pour `npm test -- <un fichier sans pile>` : décider si les fichiers demandés touchent la pile coûterait un second mécanisme.
- **Plateforme relevée sur l'image d'exécution**, dans un appel `docker image inspect` séparé de celui de l'empreinte : `npm ci` tourne dans cette image, donc c'est la plateforme qui compte pour l'arbre installé. Écarté : `docker info`, qui donne celle du serveur Docker.
- **`buildPlatform` dans les mesures seulement**, pas dans les étalonnages : la limite de #177 concerne la porte d'audit, qui ne tourne que dans une mesure.
- **CLAUDE.md** : le texte fourni par Karim pour chaque règle, une seule fois dans le fichier. La phrase sur la relecture ciblée des bloquants reste une puce à part : la règle n'est pas dans le texte fourni, et rien ne la remplace. La puce d'arrêt de « Travail autonome » renvoie à la règle du ticket de verdict.

Décidé seul : la ligne à réécrire en 3c est à la ligne 59 du fichier d'origine, pas 49 ; les mentions « décision de Karim du 01/12 », « sans issue » et « du compte rendu, de la PR et de la fiche » des anciennes puces ne sont pas reprises, le texte fourni ne les porte pas ; « Pas d'issue pour une remarque de revue… » garde la seule idée qui n'est pas dans la règle « Revues séparées ».

## Difficultés rencontrées

- **Rouge d'abord, pour de bonnes raisons** : avant le code, `tests/stack-sync.test.ts` échouait sur le module absent, `environment.buildPlatform` valait `undefined`, et `npm test` ne lançait aucune resynchronisation (statut 0 au lieu de 7). Aucune difficulté de ce côté.
- **Verrou tenu par un autre worktree** : plusieurs lancements de `npm test` ont été refusés (`refused-lock: The bench lock is held by test …`) pendant qu'une autre copie lançait ses tests. Résolution : attendre la libération du fichier de verrou avant de relancer.
- **Revue Standards : `docker compose` orphelin.** Le signal relayé à `stack-sync.ts` ne tuait que ce processus ; `docker compose up`, de son groupe, continuait verrou libéré. Trouvé par la revue Standards. Correction : le relais vise le groupe du processus de resynchronisation, avec un test rouge d'abord (un petit-enfant qui devait mourir) : il dépassait son délai, le petit-enfant survivant.
- **Revue Standards : 130 écrit en dur.** Le code de sortie d'une resynchronisation interrompue ; remplacé par `128 + constants.signals.SIGINT`.
- **Revue Spec : règle dite deux fois.** La règle sur les remarques de revue figurait aussi dans « Deux niveaux de rigueur », contre « une seule formulation par règle ». Réécrite pour ne garder que l'absence d'issue.
- **Typecheck après la correction du relais** : `sync` pouvait être `undefined` dans le gestionnaire de signal ; le test passait, `npm run typecheck` échouait. Corrigé par une lecture explicite du PID.

## Leçons

- Un script du banc qui lance un outil qui lance Docker doit relayer les signaux au groupe, pas au seul enfant : sans cela le verrou est libéré alors que la pile est encore touchée. Montré par la revue Standards.
- Un test de signal se rédige avec un petit-enfant dans le faux : un faux qui ne fait que sortir ne montre pas ce défaut.
- Les règles de `CLAUDE.md` se relisent en entier à chaque réécriture : la même règle y était dite en deux endroits. Montré par la revue Spec.

## Vérifier soi-même

```sh
npm test -- tests/stack-sync.test.ts tests/bench-lock.test.ts tests/runner/stack-not-from-this-copy.test.ts
```

Résultat observé sur le commit b9cde31, arbre propre : `Test Files  3 passed (3)`, `Tests  39 passed (39)`.

```sh
npm run typecheck
```

Résultat observé sur le même état : aucune erreur.

```sh
grep -c "Pour un ticket de verdict" CLAUDE.md
```

Résultat attendu : `1` (une seule formulation de la règle).

## Pour aller plus loin

- La limite de #177 pour `buildPlatform` : les étalonnages ne portent pas encore la plateforme.
- `shared/bench-lock.ts` et ADR 0009 : pourquoi la pile se partage sous un verrou.
- Limite connue : une reconstruction a lieu même pour un lancement de `npm test` qui ne touche pas la pile.
