# #281 · report/quota.ts : partager le prédicat des routes de score/model-routes.ts

## Objectif

`report/quota.ts` calcule l'attente après un refus pour quota, affichée sur la
page publique. Il gardait sa propre copie du motif des routes qui font
répondre le modèle, dont la seconde branche n'était pas ancrée au début : elle
reconnaissait `:generateContent` jusque dans la chaîne de requête. Le ticket
lui fait utiliser le prédicat `generates` de `score/model-routes.ts`, déjà
partagé par le coût et le contrôle du modèle.

## Notions à connaître

- **Journal de la passerelle** (`gateway.jsonl`) : une ligne JSON par
  requête de l'outil vers le modèle, avec `path`, `status` (429 pour un refus
  pour quota) et `allowed` (la passerelle a laissé passer la requête). Source
  de référence : `runner/agents/gateway/gateway.ts`, fonction qui écrit
  `kind: "request"`, et les journaux versionnés de
  `fixtures/control-runs/*/provenance/gateway.jsonl`.
- **Ancrage d'une alternative dans une expression régulière** : dans
  `/^a|b$/`, `^` ne porte que sur `a` ; `b` peut apparaître n'importe où.
  `score/model-routes.ts` place l'alternative entre parenthèses, après `^`, et
  sa branche Gemini ne lit que `[^?]*` avant le nom de la méthode : le motif
  porte sur le chemin seul. Source de référence : MDN, « Disjunction: | »
  (https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Disjunction),
  qui précise que la disjonction a la priorité la plus basse.
- **Chemins gelés** : `gates/`, `oracle/`, `score/` ne changent plus pendant
  la campagne (`score/freeze.ts`, `FROZEN_PATHS`). Les importer ne les
  modifie pas.

## Ce qui a été construit

- `report/quota.ts` : importe `generates` de `score/model-routes.ts` et
  supprime sa constante `GENERATES`.
- `tests/report/campaign-page.test.ts`, « the wait after a quota refusal » :
  un test qui prend deux lignes réelles du journal du run de contrôle
  `antigravity-cli-flash-lite-as-is/20261206T220439Z` (le premier 429 et la
  requête servie suivante), déplace le 429 sur
  `…:countTokens?alt=:generateContent`, et exige qu'aucun refus ne soit
  compté.

## Les choix faits et pourquoi

- **Importer le prédicat de `score/`**, plutôt que corriger la copie de
  `report/` : deux lecteurs du même journal ne peuvent plus diverger, et
  `score/` n'est pas modifié, ce que le gel interdit.
- **Le commentaire de `score/model-routes.ts` laissé tel quel**, alors qu'il
  ne nomme que ses usagers de `score/` : le mettre à jour toucherait un
  chemin gelé pour une phrase.
- **Un test bâti sur des lignes réelles**, plutôt que sur des lignes écrites
  à la main : règle de `CLAUDE.md` sur les fixtures qui imitent un fichier
  produit par le banc. Seul le chemin du 429 change.
- Décisions écrites dans l'issue au moment où elles ont été prises.

## Difficultés rencontrées

- En vérifiant la portée du défaut, la passerelle s'est révélée plus stricte
  que le lecteur : en relais Gemini, `GEMINI_ROUTE`
  (`runner/agents/gateway/gateway.ts`) n'accepte que des chemins ancrés, et
  refuse tout autre chemin (`allowed: false`), que `quotaWaits` écartait
  déjà. Le défaut ne pouvait donc pas changer une durée publiée sur les
  journaux produits jusqu'ici ; il a été corrigé pour aligner les lecteurs,
  et la portée est écrite dans l'issue.
- Dans la session, `npm run -s typecheck | tail` a d'abord affiché le code de
  sortie de `tail`, pas celui du typecheck. Résolution : relancer la commande
  seule ; code 0.

## Leçons

- Une règle de lecture du journal vit à un seul endroit : la copie de
  `report/quota.ts` avait divergé de `score/model-routes.ts` sans qu'aucun
  test ne le voie.
- Avant de dire qu'un défaut change un résultat, lire le producteur du
  journal : ici la passerelle filtrait déjà les chemins que le lecteur
  acceptait à tort.
- Un code de sortie se lit sur la commande seule, jamais derrière un tuyau.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/report/campaign-page.test.ts -t "whatever its query string"
```

Résultat observé sur c968f07 (test seul, avant la correction) : échec,
`"refusals": 1`, `"waitedMs": 62934`, `"waits": 1` au lieu de zéro. Sur
32d86ed : `Tests  1 passed`.

```sh
npx vitest run --project pure
```

Résultat observé sur 32d86ed, arbre propre : `Test Files  154 passed (154)`,
`Tests  2587 passed (2587)`.

## Pour aller plus loin

- Point suivant : le guide v1 (#241).
- `runner/agents/gateway/gateway.ts` garde son propre motif de routes Gemini :
  c'est un filtre d'admission, pas un lecteur du journal, et il n'a pas été
  aligné.
