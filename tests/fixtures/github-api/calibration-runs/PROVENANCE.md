# Provenance : exécutions de `calibration.yml` (#249)

Vraies réponses de l'API GitHub sur `karAmmi12/migrabench`, relevées le
2026-12-04, après la suppression de l'exécution 45409103420, avec `gh api`.
Seuls les champs lus par le banc sont gardés (aucun auteur de commit).

| Fichiers | Requête |
|---|---|
| `runs-page<n>.json` | `actions/workflows/calibration.yml/runs?per_page=100&page=<n>` (173 exécutions) |
| `run<id>-attempt1.json` | `actions/runs/<id>/attempts/1`, exécutions 46801879667 (`run_number` 141) et 165 à 174 |
| `jobs-run<id>-attempt1.json` | `actions/runs/<id>/attempts/1/jobs?per_page=100` |
| `multi-*` | l'exécution 46916250874 de `fiche-ticket.yml`, à deux tentatives : la forme d'une relance |
| `artifacts-run47228518130.json` | `actions/runs/47228518130/artifacts?per_page=100` |
