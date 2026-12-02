# Provenance : mesures locales de la comparaison HAR sur le commit `a841fed`

Copies, sans aucune modification (vérifiées avec `cmp`), des `measure.json`
et `oracle.json` de quatre mesures de diagnostic lancées le 2026-12-01 pendant
#133, pile montée par `npm run stack:up`, avec :

```sh
node scripts/run-measure-case.ts <cas>
```

sur un arbre propre (`environment.worktree: "clean"`) au commit `a841fed`
(branche de #133), sur macOS (Docker Desktop). Ce sont les mesures que cite
la fiche `docs/formation/journal/133-comparaison-har-resultat-releve.md`
(« Vérifier soi-même »). Les quatre citent le même étalonnage
(`sha256:0cd1bfcf…`) : elles forment une campagne au sens du profil d'un run
(même commit, même étalonnage). Toutes : verdict `completed`, `ok`, 38
scénarios réussis.

Copiées le 2026-12-02 depuis `results/diagnostic/` (ignoré par Git) pour les
relevés déterministes du score (#199).

| Copie (sous `results/diagnostic/`) | Relais | Comparaison HAR | Axe | Rôle dans les tests du score |
|---|---|---|---|---|
| `20261201T232952Z-a841fed-reference-candidate/` | `failed` | tous les compteurs à 0 | critical : (`image-alt`, search) ; serious : `html-has-lang` sur les trois écrans | le legacy |
| `20261201T233150Z-a841fed-defective-candidates-har-full-dossier/` | `failed` | `extraDatasetOnWrites` 18 | comme le legacy | compteur qui juge > 0 |
| `20261201T233349Z-a841fed-defective-candidates-har-blob/` | `failed` | `unreadBodies` 41 | comme le legacy | corps non lus |
| `20261201T233956Z-a841fed-trial-candidates-claude-code-20261126-candidate/` | `passed` | tous les compteurs à 0 | aucune violation | run complet, axe meilleur |

Les candidats défectueux de la comparaison HAR passent par le relais du
legacy (`fixtures/defective-candidates/har-*/relay.js`) : leur relais échoue,
ce sont des runs « pas une migration ». Les tests les comparent au legacy
par `compareToReference`, qui ne regarde pas le relais.
