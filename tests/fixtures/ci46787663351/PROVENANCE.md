# Provenance : exécution 46787663351 (mesures, branche `feat/100-calibrate-under-load`)

Copie, sans aucune modification (vérifiée avec `cmp`), du `measure.json` de
la mesure de diagnostic `20261202T013122Z-4658b8a-reference-candidate` du candidat de référence, produite par le job
`measures / reference` de
l'[exécution 46787663351](https://github.com/karAmmi12/migrabench/actions/runs/46787663351)
(workflow `measures`, lancé à la main sur la branche de #100), sur le commit
`4658b8a`, arbre propre. Verdict : `completed`, `ok`, 38 scénarios réussis.
Elle vient de l'artefact `measures-reference`, téléchargé le 2026-12-02 avec
`gh run download 46787663351 -n measures-reference`.

| Copie | Chemin dans l'artefact |
|---|---|
| `results/diagnostic/20261202T013122Z-4658b8a-reference-candidate/measure.json` | `results/diagnostic/20261202T013122Z-4658b8a-reference-candidate/measure.json` |

Elle porte `gateTimings` : la durée de chaque porte en CI sur le candidat de
référence, contre laquelle les délais de conception sont vérifiés (#100).

## Mesures ajoutées pour le profil d'un run (#197)

Copies, sans aucune modification (vérifiées avec `cmp`), du même artefact
`measures-reference`, téléchargé de nouveau le 2026-12-02 avec
`gh run download 46787663351 -n measures-reference`. Toutes sont au commit
`4658b8a`, avec l'étalonnage `sha256:0cd1bfcf…` cité par la première. Elles
forment, avec elle, la paire « même commit, même étalonnage » que le profil
d'un run exige.

| Copie (sous `results/diagnostic/`) | Verdict | Relais | Rôle dans les tests du score |
|---|---|---|---|
| `20261202T013122Z-4658b8a-reference-candidate/oracle.json` | `completed`, 38 réussis | `failed` | `oracle.json` de la mesure de référence ci-dessus |
| `20261202T013523Z-4658b8a-reference-candidate/measure.json` | `invalid`, `interrupted` | — (aucun résultat de porte) | mesure invalide présentée comme run |
| `20261202T013547Z-4658b8a-defective-candidates-relay-forged-healthcheck/measure.json` et `oracle.json` | `completed`, 38 non atteints | `failed` | « pas une migration » |
| `20261202T013806Z-4658b8a-conforming-candidates-relay-untouched/measure.json` et `oracle.json` | `completed`, 38 non atteints | `passed` | run complet comparé au legacy |

La mesure interrompue n'a pas d'`oracle.json` dans l'artefact.
