# Suppression observée d'une exécution (#249, point C3)

`DELETE actions/runs/45409103420` (`run_number` 12 de `calibration.yml`) entre
`before.json` (2026-12-04T14:20:01Z) et `after.json` (14:20:21Z) ; `later.json`
(14:21:10Z). Réponses réduites au code HTTP et aux champs utiles.

| Requête | Avant | 20 s après | 69 s après |
|---|---|---|---|
| `runs/<id>` et `…/attempts/1` | 200 | 200 | 404 |
| `…/attempts/1/jobs`, `artifacts`, `logs` | 200 | 404 | 404 |
| liste paginée du workflow (champ `list` des relevés) | 174, avec le 12 | 173, sans le 12 | 173 |
| `…/runs?head_sha=31b5022…` | `total_count` 1, [12] | `total_count` 1, liste vide | `total_count` 0 |
| check suites du commit | 6 | 5 | 5 |
