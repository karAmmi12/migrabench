# #237 · Gel de fin de phase B

## Objectif

Avant le premier run compté de la campagne AS-IS, le kit doit être figé : le
plafond de durée, N, l'ordre des lancements de la phase D, les configurations
et la déclaration d'hypothèse. Chaque valeur doit se recalculer depuis les runs
de contrôle versionnés, par les règles de la spec 06, au lieu d'être écrite à
la main. Le ticket fige ces valeurs pour les deux outils mesurés (Claude Code,
Antigravity CLI sur Flash Lite) ; Codex est branché sans run (ADR 0014).

## Notions à connaître

- **Plafond de durée** : borne fixée sur des durées, jamais sur la qualité d'un
  candidat ; règle de la spec 06, « Plafond de durée ».
- **Quota par minute et quota quotidien (RPD)** : l'API Gemini limite les
  requêtes et les jetons d'entrée par minute, et les requêtes par jour. Source :
  https://ai.google.dev/gemini-api/docs/rate-limits
- **`rate_limit_event`** : événement du journal de session de Claude Code qui
  donne l'utilisation des fenêtres de 5 h et de 7 jours ; lu dans le journal
  versionné du run de contrôle, pas dans une page d'usage.
- **Merge commit** : le gel se fusionne sans squash pour garder dans l'historique
  de `main` le commit qui le porte (spec 06, G5 ; ADR 0010).

## Ce qui a été construit

- `prompts/as-is/campaign.json` : `ceilingMs` 3 600 000, `n` 5, la VM de Docker,
  et `phaseD`, l'ordre des quinze lancements (cinq références, dix candidats).
- `score/kit-campaign.ts` : le champ `phaseD` et le contrôle de sa forme
  (`checkPhaseD`) ; `tests/score/kit-campaign.test.ts`, `campaign-checks.test.ts`
  et `tests/runner/agent-run/` suivent ce nouveau champ.
- `results/configurations/` : `claude-code-without-framing` et
  `antigravity-cli-without-framing` (`gemini-3.5-flash-lite`, `customModel: true`,
  `effort: high`), avec `runs: []`.
- `score/hypothesis.json` : la paire `tool` nomme `antigravity-cli-with-framing`.
- `tests/score/kit-as-is.test.ts` : recalcule plafond, N et ordre depuis les runs
  de contrôle de `fixtures/control-runs/`.
- `docs/specs/06-campagne-as-is.md` : source du quota de Claude, comptage des 429,
  valeurs figées, durées affichées sans comparaison.
- `site/public.html`, `site/technical.html` : régénérés (la paire d'outils change).

## Les choix faits et pourquoi

- **Plafond = 3 600 000 ms** (G2) : la règle max(10 × 332 462 ms, 3 × Dmax) donne
  3 324 620 ms, arrondi aux 5 minutes du dessus. Dmax vient des deux runs finis
  (624 630 ms et 379 275 ms) ; le run Hydrogen, arrêté par `usage-limit`, est exclu.
- **N = 5** (G3, G9, G10) : la part de quota de Claude vient des `rate_limit_event`
  du journal versionné, une borne basse écrite en limite, plutôt que de la page
  d'usage de claude.ai, qui n'a pas été lue. Pour Antigravity, c = 52 requêtes,
  429 compris, par prudence (la documentation ne dit pas s'ils entrent dans le
  RPD) ; la conclusion N = 5 n'en dépend pas.
- **Ordre de la phase D** (G4) : les références coupent les candidats en écarts de
  3, 3, 2 et 2, et l'outil de tête tourne d'un tour à l'autre. Seule sa forme est
  contrôlée par le score (G6).
- **Durées affichées, jamais comparées** (G8) : l'attente due au quota par minute
  pèse 289,4 s sur 379,3 s chez Antigravity. La page l'affiche à titre
  d'information, sans classement ; le calcul se fera dans `report/` (#240), `score/`
  et le plafond ne changent pas. La spec est amendée en ce sens.
- **Gel en merge commit** (G5) : `phaseD` est un champ de `kit-campaign/1` (G6).
- **Décidé seul : le test de déclaration utilise l'identifiant
  `antigravity-cli-with-framing`** pour sa constante, plutôt qu'une nouvelle
  déclaration de test, puisqu'il ne vérifie que la correspondance avec le fichier.

## Difficultés rencontrées

Session d'origine indisponible : à compléter par l'humain.

## Leçons

Session d'origine indisponible : à compléter par l'humain.

## Vérifier soi-même

```sh
npm test -- tests/score/kit-as-is.test.ts
# Tests  6 passed (6)
node -e 'const k=require("./prompts/as-is/campaign.json");console.log(k.ceilingMs,k.n,k.phaseD.length)'
# 3600000 5 15
npm test -- tests/score/hypothesis.test.ts tests/report/report.test.ts
# Tests  67 passed (67)
```

## Pour aller plus loin

- #240 : la page publique et le calcul de l'attente due au quota par minute.
- ADR 0013 (Google sur Flash Lite) et ADR 0014 (Codex branché, non mesuré).
- Limite connue : la part de quota de Claude est une borne basse (le premier
  `rate_limit_event` arrive après la première requête), et les jetons de la
  passerelle ne concordent pas avec AI Studio.
