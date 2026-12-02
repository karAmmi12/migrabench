# Provenance : mesure locale du candidat de référence sur le commit `619d945`

Copie, sans aucune modification (vérifiée avec `cmp`), du `measure.json` de
la mesure de diagnostic `20261202T010123Z-619d945-reference-candidate`, lancée le 2026-12-02 pendant #100 par :

```sh
npm run stack:up
npm run migrabench -- measure --candidate fixtures/reference-candidate
```

sur un arbre propre (`environment.worktree: "clean"`) au commit `619d945` de
la branche `feat/100-calibrate-under-load`, sur macOS (Docker Desktop).
Verdict : `completed`, `ok`. C'est la première mesure qui relève
`candidateUsage` (un conteneur `candidate` par démarrage, redémarrages du
legacy par les portes compris) et `gateTimings`.

| Copie | Contenu |
|---|---|
| `results/diagnostic/20261202T010123Z-619d945-reference-candidate/measure.json` | la mesure |
