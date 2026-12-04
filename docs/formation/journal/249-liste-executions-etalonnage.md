# #249 · Étape 6 · S4 bis. Toutes les exécutions d'étalonnage dans le fichier de campagne

## Vérifier soi-même

### Suppression observée d'une exécution (point C3, autorisée par Karim le 04/12)

Écrit **avant** la suppression, sur la branche `feat/249-calibration-runs`
partie de `cdf2210`.

| Champ | Valeur |
|---|---|
| Identifiant | 45409103420 |
| Numéro (`run_number`) | 12 |
| Workflow | `.github/workflows/calibration.yml` (« Étalonnage ») |
| PR | #95, fusionnée le 24/11 à 14:13:42Z, branche `fix/92-bench-lock-machine-wide` |
| Commit | `31b5022124114b33c2c4b287b32d65b7db0358ac` |
| Créée le | 2026-11-24T13:59:14Z, avant tout commit de gel (aucun n'existe) |
| Jobs | `changes` réussi, `calibration` ignoré |
| Artefacts | 0 |
| Citations | aucune dans `origin/main`, aucune issue ni PR (recherche de l'identifiant) |

Relevé avant, le 2026-12-04T14:20:01Z : `GET …/actions/runs/45409103420`,
`…/attempts/1`, `…/attempts/1/jobs`, `…/artifacts`, `…/logs` répondent 200 ;
la liste de `calibration.yml` porte 174 exécutions, numéros 10 à 14 :
45404468337, 45406035477, **45409103420**, 45409984570, 45412916307.
