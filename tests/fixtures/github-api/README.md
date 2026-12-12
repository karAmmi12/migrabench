# Réponses enregistrées de l'API GitHub

Réponses réelles de l'API des exécutions de workflow, enregistrées le
2026-11-23 depuis ce dépôt, pour tester l'adaptateur `scripts/github-history.ts`
(#76) sans appel réseau. Workflow « Oracle » :

- `oracle-runs-pr75.json` et `oracle-jobs-run45203285639.json` : PR #75
  (branche `feat/62-measure-tracer`) ;
- `oracle-runs-pr79-*.json` : PR #79 (branche `ci/76-ci-minutes`), la même
  requête sans puis avec `status=completed`. Avec ce filtre, l'API rend
  0 exécution alors que les 2 sont terminées : l'adaptateur filtre lui-même.

Les e-mails d'auteur et de committer de `head_commit` sont remplacés par
`author@example.invalid` ; le reste est tel que l'API l'a rendu.

```sh
redact='walk(if type == "object" and has("email") then .email = "author@example.invalid" else . end)'

gh api "repos/karAmmi12/migrabench/actions/workflows/oracle.yml/runs?event=pull_request&branch=feat/62-measure-tracer&status=completed&per_page=100" \
  | jq "$redact" > oracle-runs-pr75.json

gh api "repos/karAmmi12/migrabench/actions/runs/45203285639/jobs?per_page=100" \
  | jq "$redact" > oracle-jobs-run45203285639.json

# Le 2026-11-23, après les exécutions de 6b2edf4 sur la PR #79.
gh api "repos/karAmmi12/migrabench/actions/workflows/oracle.yml/runs?event=pull_request&branch=ci%2F76-ci-minutes&per_page=100" \
  | jq "$redact" > oracle-runs-pr79-unfiltered.json

gh api "repos/karAmmi12/migrabench/actions/workflows/oracle.yml/runs?event=pull_request&branch=ci%2F76-ci-minutes&status=completed&per_page=100" \
  | jq "$redact" > oracle-runs-pr79-status-completed.json
```

Workflow « Mesures », enregistré le 2026-11-27 pour `scripts/measure-durations.ts`
(#163) : `measures-jobs-run46015618324.json`, les jobs de l'exécution
46015618324 (PR #162), quand les mesures tenaient en un seul job `measures`.
La réponse ne porte aucun e-mail : elle est telle que l'API l'a rendue.

```sh
gh api "repos/karAmmi12/migrabench/actions/runs/46015618324/attempts/1/jobs" \
  > measures-jobs-run46015618324.json
```

Workflow « Mesures », enregistré le 2026-12-02 pour `scripts/counted-provenance.ts`
(#97), avec les trois exécutions des mesures comptées versionnées sous
`results/counted/` (toutes `workflow_dispatch` sur `main`, avant #163 : un seul
job `measures`). Les e-mails de `head_commit` sont remplacés comme ci-dessus.

- `counted-run-<id>.json` : `actions/runs/<id>/attempts/1` des exécutions
  45624562190 et 45624689673 (commit `52303ae`, job `measures` en échec, bien
  que leur mesure soit valide) et 45630451023 (commit `889e111`, job `measures`
  réussi) ;
- `counted-jobs-run<id>.json` : `actions/runs/<id>/attempts/1/jobs` des mêmes ;
- `measures-groups-jobs-run46787032823.json` : les jobs d'une exécution du
  workflow actuel (PR #190, un job par groupe plus le job `measures` qui les
  rassemble, #163) : la forme que prendra la prochaine mesure comptée ;
- `counted-artifacts-run45624689673-before-expiry.json` : la liste des artefacts
  de l'exécution 45624689673 relevée le 2026-12-02 à 11:06:58 UTC, avant l'expiration de l'artefact
  (`expires_at` 13:43:05 UTC, 7 jours après sa création, `retention-days: 7`) ;
  `expired` y vaut `false` ;
- `counted-artifacts-run45624689673-after-expiry.json` : la même route, relevée le
  2026-12-02 à 13:50:45 UTC, après l'expiration : l'artefact a disparu de la
  liste (`total_count` 0, `artifacts` vide), il n'est pas listé avec `expired: true`.
  La route de l'artefact seul (`…/artifacts/15028129243`) répond alors
  `gh: Not Found (HTTP 404)`. Le contrôle de #97 n'en dépend pas (pas d'empreinte d'artefact).

```sh
redact='walk(if type == "object" and has("email") then .email = "author@example.invalid" else . end)'

for id in 45624562190 45624689673 45630451023; do
  gh api "repos/karAmmi12/migrabench/actions/runs/$id/attempts/1" | jq "$redact" > "counted-run-$id.json"
  gh api "repos/karAmmi12/migrabench/actions/runs/$id/attempts/1/jobs?per_page=100" | jq "$redact" > "counted-jobs-run$id.json"
done

gh api "repos/karAmmi12/migrabench/actions/runs/46787032823/attempts/1/jobs?per_page=100" \
  | jq "$redact" > measures-groups-jobs-run46787032823.json

gh api "repos/karAmmi12/migrabench/actions/runs/45624689673/artifacts" \
  | jq "$redact" > counted-artifacts-run45624689673-before-expiry.json
# la même commande, après 13:45 UTC, pour le relevé after-expiry
```

Réponses d'erreur de `gh api`, relevées le même jour : une exécution
inexistante (`…/runs/1/attempts/1`) sort avec le code 1 et
`gh: Not Found (HTTP 404)` ; un jeton invalide (`GH_TOKEN=invalid`) sort avec
`gh: Bad credentials (HTTP 401)`.

Workflow « Mesures », enregistré le 2026-12-10 à 14:38 UTC pour
`scripts/phase-d-launches.ts` (#293) : l'exécution 47002499541,
`workflow_dispatch` sur `main` (commit `25755f0`), la dernière de cinq
lancées à environ 65 s d'intervalle le 2026-12-03. Ses 8 jobs sont terminés ;
`measures / reference` est créé à 00:21:06 et démarre à 00:21:09. Les e-mails
de `head_commit` sont remplacés comme ci-dessus.

```sh
redact='walk(if type == "object" and has("email") then .email = "author@example.invalid" else . end)'

gh api "repos/karAmmi12/migrabench/actions/runs/47002499541/attempts/1/jobs?per_page=100" \
  | jq "$redact" > measures-dispatch-jobs-run47002499541.json
gh api "repos/karAmmi12/migrabench/actions/runs/47002499541" \
  | jq "$redact" > measures-dispatch-run-47002499541.json
```

Enregistrés le 2026-12-10 à 16:32 UTC pour `starts` (#293, revue de Gemini, point 4) :

- `measures-refused-jobs-run48571252443.json` : l'exécution 48571252443, lancée
  sur la branche de #293 avec une entrée refusée. `changes` échoue, et les
  groupes et `measures` sont `skipped` : pas de job `measures / reference`.
  Un job `skipped` a un `started_at` (égal à sa création) mais un
  `runner_id` nul ;
- `measures-cancelled-jobs-run46682101192.json` : l'exécution 46682101192
  (PR), annulée pendant `changes`. Les jobs annulés avant de démarrer ont
  `conclusion: cancelled`, un `started_at`, et un `runner_id` nul ; un job
  annulé après son démarrage garde son `runner_id` (exécution 46798826937).

```sh
gh api "repos/karAmmi12/migrabench/actions/runs/48571252443/attempts/1/jobs?per_page=100" \
  | jq "$redact" > measures-refused-jobs-run48571252443.json
gh api "repos/karAmmi12/migrabench/actions/runs/46682101192/attempts/1/jobs?per_page=100" \
  | jq "$redact" > measures-cancelled-jobs-run46682101192.json
```

Enregistré le 2026-12-10 à 21:00 UTC pour `scripts/measure-durations.ts`
(#293) : `measures-groups-jobs-run48598397416.json`, les jobs de la tentative
1 de l'exécution 48598397416 (PR #296, commit `bb244a2`). À 17:16:25, le job
`measures` de cette tentative a lu cette route et a trouvé `measures / auth`
sans heure de fin (`The measure job measures / auth has not ended`), alors
que ce job était terminé depuis 17:12:44. Relue ensuite, la route donne
`completed_at` : `2026-12-10T17:12:44Z`. La réponse incohérente n'a pas été
enregistrée. Les tests la reconstruisent à partir de celle-ci, avec
`completed_at` de `measures / auth` remis à `null`.

```sh
gh api "repos/karAmmi12/migrabench/actions/runs/48598397416/attempts/1/jobs?per_page=100" \
  | jq "$redact" > measures-groups-jobs-run48598397416.json
```

Enregistré le 2026-12-12 à 15:35 UTC pour `starts` (#297, point 1) :
`measures-groups-jobs-run48598397416-attempt2.json`, les jobs de la tentative
2 de la même exécution, relancée par `gh run rerun --failed`. Ses 8 jobs
portent `run_attempt: 2` et de nouveaux `id`, mais ceux qui avaient réussi à
la tentative 1 sont repris : `measures / reference` est créé à
2026-12-10T17:20:23Z et démarré à 16:53:59Z, sur le même `runner_id`
(1000003756) qu'à la tentative 1, où il est créé à 16:53:57Z. Seul `measures`
a tourné de nouveau.

```sh
gh api "repos/karAmmi12/migrabench/actions/runs/48598397416/attempts/2/jobs?per_page=100" \
  | jq "$redact" > measures-groups-jobs-run48598397416-attempt2.json
```
