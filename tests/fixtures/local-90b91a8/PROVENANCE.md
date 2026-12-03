# Provenance : mesure locale du candidat de référence sur le commit `90b91a8`

Copie, sans aucune modification (vérifiée avec `cmp`), du `measure.json` de
la mesure de diagnostic `20261203T152809Z-90b91a8-reference-candidate`,
lancée le 2026-12-03 pendant #113 par :

```sh
npm run stack:up
npm run migrabench -- measure --candidate fixtures/reference-candidate
```

sur un arbre propre (`environment.worktree: "clean"`) au commit `90b91a8` de
la branche `feat/113-calibration-validity`, sur macOS (Docker Desktop).
Verdict : `completed`, `ok`. L'étalonnage appliqué, celui de l'exécution
46801879667, est périmé : `environment.limits.calibration` porte `valid:
false`, `measureInputsDigest`, sans `calibrationInputsDigest`, et `stale`.

| Copie | Contenu |
|---|---|
| `results/diagnostic/20261203T152809Z-90b91a8-reference-candidate/measure.json` | la mesure |
