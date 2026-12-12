# #297 · Lanceur phase D : corrections de starts après les lancements

## Objectif

La commande `starts` du lanceur de la phase D relit sur l'API GitHub, après
les exécutions, quand le job `measures / reference` a été créé et quand il a
vraiment démarré. Elle écrivait une attente négative pour un job repris par
une relance partielle, acceptait un journal vide ou incomplet, et annonçait
« terminé avant les groupes » pour une tentative qui n'avait pas encore créé
ses groupes. Le ticket corrige ces trois points, complète la borne du délai
du groupe `reference`, et règle deux restes de #301 : la phrase sur les
gammes de modèles, qui oubliait l'effort, et `site:scan`, qui acceptait une
valeur qui n'est pas une adresse. Il aligne aussi `THIRD_PARTY_NOTICES.md` et
un commentaire de test sur les bases d'avis du 11/12.

## Notions à connaître

- **Tentative d'une exécution** : une relance (`gh run rerun`) ajoute une
  tentative à la même exécution ; `--failed` ne relance que les jobs en échec
  et leurs dépendances. Source : manuel de GitHub CLI
  (https://cli.github.com/manual/gh_run_rerun), et l'aide locale
  `gh run rerun --help`.
- **Jobs d'une tentative** : la route « List jobs for a workflow run attempt »
  (`actions/runs/<id>/attempts/<n>/jobs`) rend chaque job avec `created_at`,
  `started_at` et `runner_id`. Source : documentation de l'API REST
  (https://docs.github.com/en/rest/actions/workflow-jobs).
- **Job repris** : dans la réponse réelle de la tentative 2 de l'exécution
  48598397416, les jobs réussis à la tentative 1 portent un nouvel `id` et
  `run_attempt: 2`, mais gardent le démarrage de la tentative 1 (16:53:59) et
  son runner (1000003756), avec une création de la tentative 2 (17:20:23).
  Source : `tests/fixtures/github-api/measures-groups-jobs-run48598397416-attempt2.json`
  et son README.
- **Scan non évaluable** : un contrôle qui ne peut rien chercher ne réussit
  jamais (`CLAUDE.md`, « Règles de preuve ») ; `site:scan` sort alors avec le
  code 1.

## Ce qui a été construit

- `scripts/phase-d-launches.ts` : `attemptStart` reçoit les tentatives déjà
  lues (`earlier`). Un job dont le démarrage est celui d'une tentative
  précédente s'écrit avec la création et le démarrage de celle-ci, et la
  note « job taken over from attempt N ». Un démarrage antérieur à la
  création, sans tentative qui l'explique, s'écrit `startedAt: null`. Sans
  job de mesure, la tentative est « en attente » sauf si tout est terminé et
  qu'un job n'a pas réussi. `startsRefusal` refuse un journal vide, un
  journal plus long que le kit, et un journal plus court sans `--partial`.
- `scripts/launch-phase-d.ts` : `starts [--partial]`, la lecture des
  tentatives dans l'ordre (chacune avec les précédentes), et `readKit`,
  partagé avec les prérequis.
- `docs/campagne-entreprise.md` : le job repris et l'option `--partial`.
- `tests/fixtures/github-api/measures-groups-jobs-run48598397416-attempt2.json`
  et sa provenance dans le README des fixtures.
- `tests/measures-workflow.test.ts` : la borne du délai du groupe `reference`
  compte `relayGate.timeoutMs` et `DOCKER_TIMEOUTS.command` de `usage.end`.
- `report/public.ts` : la clé de `modelRanges` comprend l'effort.
- `report/site-scan.ts` (`isEmailAddress`) et `scripts/site-scan.ts` : une
  valeur de `MIGRABENCH_CAMPAIGN_ACCOUNT` qui n'est pas une adresse entière
  rend le scan non évaluable, sans afficher la valeur.
- `THIRD_PARTY_NOTICES.md` et `tests/gates/audit-stack.test.ts:2` : les
  bases `osv-npm-2026-12-11` et `osv-maven-2026-12-11`.

## Les choix faits et pourquoi

- **Rapprocher par le démarrage**, plutôt que par l'`id` du job : la réponse
  réelle montre que l'`id` change d'une tentative à l'autre, alors que
  `started_at` est conservé. Une tentative suivante démarre toujours plus
  tard que la précédente : le même démarrage ne peut venir que d'un job
  repris.
- **Chercher la première tentative qui a démarré à cette heure** : sur une
  chaîne de relances (3 reprend 2, qui reprenait 1), c'est la tentative où le
  job a tourné, la 1.
- **Démarrage antérieur à la création et inexpliqué : `startedAt: null`**,
  plutôt qu'une erreur : la tentative reste visible avec sa raison, et
  `launchStarts` refuse d'écrire si c'est la dernière. Jamais d'attente
  négative.
- **`--partial` n'accepte jamais un journal vide**, ni plus long que le kit :
  un journal vide ne contient rien à lire, et un journal plus long n'est pas
  celui du kit.
- **« En attente » sans job de mesure, sauf échec visible** : une tentative
  s'est arrêtée avant les groupes seulement si tous ses jobs sont terminés et
  que l'un n'a pas réussi (`changes` en échec ou annulé, groupes `skipped`).
- **`relayGate.timeoutMs` lu sur la porte** plutôt que d'exporter
  `RELAY_TIMEOUT_MS` : `gates/` est un chemin gelé, le test lit la valeur sans
  le modifier.
- **Adresse jugée par le motif `EMAIL` du scan, ancré** : le scan cherche
  l'adresse avec ce motif ; une valeur qu'il ne reconnaît pas comme une
  adresse entière ne serait pas cherchée comme telle.

## Difficultés rencontrées

- La sonde du calcul de la borne, écrite d'abord comme un test Vitest dans
  `.probes/`, n'a rien affiché, cause non cherchée ;
  relancée en script Node simple, elle a donné 95,7 min avant et 98,2 min
  après les deux termes.
- Revue de spec : un job repris rendu sans `created_at` n'était pas reconnu
  (la détection exigeait un démarrage antérieur à la création) ; corrigé dans
  `a03b08a` en rapprochant d'abord par le démarrage, test rouge d'abord.
- Revue de spec : un journal de plus de 15 lancements passait ; corrigé dans
  `a03b08a`, refusé même avec `--partial`.
- Revue des normes : une réponse d'API vide écrite à la main dans un test ;
  corrigé en la dérivant d'une réponse réelle par `variant`. Même revue :
  lecture du kit copiée (`readKit`), nom `startsScope` peu parlant
  (`startsRefusal`), motif recréé à chaque appel (constante).

## Leçons

- Une anomalie d'API se comprend sur la réponse réelle, enregistrée avant le
  code : l'`id` nouveau du job repris n'apparaissait pas dans l'issue, et il
  a écarté le rapprochement par identifiant.
- Détecter un cas par sa conséquence (attente négative) laisse passer les
  variantes où la conséquence manque (pas de `created_at`) : la revue de spec
  l'a montré, la détection porte maintenant sur la cause (le démarrage
  repris).
- Une borne « au plus » appelle sa sœur « au moins » : la revue a trouvé le
  journal trop long à côté du journal trop court demandé par l'issue.

## Vérifier soi-même

```sh
npx vitest run tests/phase-d-launches.test.ts tests/launch-phase-d.test.ts tests/report/site-scan.test.ts
```

Observé à `a03b08a`, seule cette fiche hors commit : `Tests  81 passed (81)`.

```sh
jq -c '.jobs[] | select(.name == "measures / reference") | {run_attempt, created_at, started_at, runner_id}' \
  tests/fixtures/github-api/measures-groups-jobs-run48598397416-attempt2.json
```

Observé : `{"run_attempt":2,"created_at":"2026-12-10T17:20:23Z","started_at":"2026-12-10T16:53:59Z","runner_id":1000003756}`.

```sh
npm test
```

Observé à `a03b08a`, arbre propre : `Tests  3278 passed (3278)`.

## Pour aller plus loin

- Une exécution annulée après un `changes` réussi, avant la création des
  groupes, reste « en attente » pour `starts`, qui ne lit pas le statut de
  l'exécution : limite connue.
- #239 : la phase D, dont le journal passe par `starts` avant d'être copié
  sous `results/campaigns/`.
- ADR 0012 et la spec de l'étape 6 : les gammes de prix des modèles et le
  scan de `site/` avant publication.
