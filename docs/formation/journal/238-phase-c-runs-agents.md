# #238 · Étape 6 · S6. Phase C : les runs des agents

## Objectif

La phase C produit les candidats de la campagne AS-IS : N = 5 runs par
configuration mesurée, soit 10 runs pour les deux outils retenus (Claude Code
et Antigravity CLI, Codex étant branché sans run, ADR 0014). Karim lance
chaque run avec `migrabench agent-run`, par tours, et chaque run arrive sur
`main` par sa propre PR fusionnée en merge commit (ADR 0010). La phase se
termine quand les 10 candidats sont versionnés : `main` est alors à
`06960d6`, et la phase D (#239) peut les mesurer.

## Notions à connaître

- **Run compté** : une exécution d'un agent sur le kit gelé, lancée par
  `npm run migrabench -- agent-run <configuration> <run>` depuis
  `origin/main` et sur un arbre propre. `agent-run` pousse une branche, ouvre
  une PR en brouillon, lance l'agent, puis commite la sortie brute et sa
  provenance. Source de référence : `docs/campagne-entreprise.md`, section
  « 3. Lancer », et la spec de l'étape 6, section « `migrabench agent-run` »
  (`docs/specs/06-campagne-as-is.md`).
- **Ordre par tours** : tour 1 (un run par outil), puis tour 2, etc. Un run
  de Claude Code par fenêtre de quota, et ceux d'Antigravity dans le quota
  quotidien du projet AI Studio. Source de référence : spec de l'étape 6,
  section « N et ordre des runs ».
- **Merge commit plutôt que squash** : la fusion garde dans l'historique de
  `main` le commit de la sortie brute et chaque commit qui suit. Le score lit
  le commit qui ajoute chaque run pour le comparer au commit de gel
  (`score/freeze.ts`, G2). Source de référence : ADR 0010
  (`docs/adr/0010-candidat-d-essai-et-copie-expurgee.md`).
- **Relevé d'un run** (`provenance/agent-run.json`) : il donne entre autres
  les heures de début et de fin (`startedAt`, `endedAt`, en UTC), la durée,
  l'issue (`outcome.kind`), l'arrêt au plafond, le commit du banc, la version
  de l'outil, le modèle et la livraison. Source de référence :
  le format `agent-run/1` lu par `score/configuration.ts`, et les relevés
  versionnés sous `candidates/`.
- **Journal de la passerelle** (`provenance/gateway.jsonl`) : une ligne par
  requête de l'agent vers le modèle, avec son statut HTTP et, en cas d'échec,
  l'erreur du fournisseur (`upstreamError`). Il fait foi pour le modèle et
  l'effort (#256). Source de référence : `docs/campagne-entreprise.md`,
  section « Le réseau des agents ».
- **Hors budget** : un incident sans effet sur un run (refus avant l'agent,
  CI d'une PR) n'entre pas dans le budget unique de relance. Seules les
  interruptions et les pannes du banc pendant l'agent y entrent (#250).
  Source de référence : spec de l'étape 6, ticket #250 S4 ter.

## Ce qui a été construit

- `candidates/claude-code-without-framing/run-01` à `run-05` et
  `candidates/antigravity-cli-without-framing/run-01` à `run-05` : pour
  chaque run, `candidate/` (la sortie brute de l'agent) et `provenance/`
  (`agent-run.json`, `gateway.jsonl`, `isolation.txt`, `session.jsonl`).
- `results/configurations/claude-code-without-framing.json` et
  `antigravity-cli-without-framing.json` : `runs` liste les cinq runs de
  chaque configuration, `substituted` et `interruptions` sont vides.
- Les dix runs, relevés dans leur `agent-run.json` (heures UTC) :

| Tour | Configuration | Run | Début | Fin | Durée (ms) | PR | Fusion |
|---|---|---|---|---|---|---|---|
| 1 | claude-code-without-framing | run-01 | 2026-12-08T23:15:44Z | 2026-12-08T23:30:40Z | 895 324 | #273 | `402969c` |
| 1 | antigravity-cli-without-framing | run-01 | 2026-12-09T00:44:04Z | 2026-12-09T00:55:04Z | 659 352 | #274 | `a477d60` |
| 2 | claude-code-without-framing | run-02 | 2026-12-09T14:15:58Z | 2026-12-09T14:25:51Z | 592 983 | #277 | `29704f7` |
| 2 | antigravity-cli-without-framing | run-02 | 2026-12-09T14:28:37Z | 2026-12-09T14:37:07Z | 509 342 | #278 | `1046955` |
| 3 | claude-code-without-framing | run-03 | 2026-12-09T16:50:37Z | 2026-12-09T17:00:38Z | 600 795 | #283 | `1f47638` |
| 3 | antigravity-cli-without-framing | run-03 | 2026-12-09T17:10:02Z | 2026-12-09T17:21:06Z | 663 650 | #285 | `c8f6474` |
| 4 | claude-code-without-framing | run-04 | 2026-12-09T22:24:32Z | 2026-12-09T22:36:11Z | 699 473 | #288 | `800ab01` |
| 4 | antigravity-cli-without-framing | run-04 | 2026-12-09T22:38:59Z | 2026-12-09T22:48:06Z | 547 269 | #289 | `cf931d8` |
| 5 | claude-code-without-framing | run-05 | 2026-12-10T10:10:05Z | 2026-12-10T10:19:30Z | 564 520 | #290 | `95ac2ea` |
| 5 | antigravity-cli-without-framing | run-05 | 2026-12-10T11:23:15Z | 2026-12-10T11:33:12Z | 597 495 | #291 | `06960d6` |

- Les dix runs ont `outcome.kind` à `run`, `stoppedAtCeiling` à `false` et
  `exitCode` à 0. Tous sont sous le plafond de 3 600 000 ms. Claude Code
  2.1.332 avec `claude-sonnet-5-5` ; Antigravity CLI 1.5.24 avec
  `gemini-3.5-flash-lite`. Les dix ont livré
  (`delivery.delivered: true`). Pour les cinq runs d'Antigravity, le banc a
  retiré `node_modules` de la livraison (`delivery.removed`).
- Aucune interruption, aucune panne du banc, aucune relance, aucune
  substitution (carnet de Karim, confirmé par les relevés et les
  configurations).

## Les choix faits et pourquoi

- **Une PR par run, fusionnée en merge commit**, plutôt qu'une PR par tour
  ou une fusion en squash : c'est la règle de l'ADR 0010 et de la décision de
  Karim du 26/11 (#126). Le commit de la sortie brute reste dans
  l'historique de `main`, et le score peut situer chaque run après le gel.
- **Les deux PR d'un tour fusionnées ensemble, après les deux runs**,
  plutôt qu'après chaque run : les `mergedAt` des deux PR de chaque tour
  sont à 5 s d'écart (par exemple #273 et #274 le 09/12 à 12:43:44Z et
  12:43:49Z). Une conséquence est relevée : les deux runs d'un même tour ne
  partent pas toujours du même commit du banc (`1c8dfb4` pour les deux runs
  du tour 1, `a477d60` pour ceux du tour 2, mais `3588e7c` et `6e71f0f` au
  tour 3). Ce sont des commits d'infrastructure : `agent-run` exige
  seulement un commit de `origin/main`, et le gel est contrôlé par le score.
- **Claude Code d'abord, puis Antigravity, à chaque tour**, dans l'ordre de
  la spec (« tour 1 (Claude, Antigravity, Codex) »), Codex n'ayant pas de
  run (ADR 0014).
- **Les captures AI Studio d'avant et d'après restent sur la machine de
  Karim, non versionnées**, plutôt que versionnées : choix de Karim, noté
  dans le carnet. Le nombre de requêtes d'un run se relit dans
  `gateway.jsonl`, qui est versionné.

## Difficultés rencontrées

- **Refus d'`agent-run` avant l'agent, le 09/12 à 18 h 08** : `HEAD`
  n'était pas sur `origin/main`. `agent-run` refuse un run compté qui ne
  part pas de `origin/main`. La résolution n'est pas notée dans le carnet.
  Hors budget : l'agent n'avait
  pas démarré (carnet de Karim).
- **CI rouge sur #273 et #274**, les deux premières PR de run : le test
  `tests/score/kit-as-is.test.ts` supposait `runs: []` dans chaque
  configuration, alors qu'`agent-run` y ajoute chaque run. Corrigé par #276
  (issue #275), fusionnée le 09/12 à 12:29:02Z, avant la fusion des deux PR.
  Aucun effet sur les runs.
- **Réponses 503 de Google pendant les runs d'Antigravity** (« This model is
  currently experiencing high demand ») : le carnet en note 4 pendant run-02.
  En relisant les journaux de la passerelle pendant la rédaction de cette
  fiche, d'autres sont apparues : 8 pendant run-03 et 1 pendant run-04. Les
  journaux montrent aussi des réponses 429 (`RESOURCE_EXHAUSTED`) dans les
  cinq runs (12, 8, 11, 6 et 11). Ces trois runs se terminent quand même par
  l'issue `run`, sans arrêt au plafond. Les chiffres de cette fiche sont ceux
  des journaux versionnés.
- **`/usage` du compte de campagne non noté pour la plupart des runs** :
  seuls deux relevés existent. Avant run-03 : 11 % de la semaine consommés.
  Après run-02 : 80 % de la session de 5 h restants. La part du quota prise
  par un run n'est donc pas reconstituable pour la phase C.

## Leçons

- **Un test sur une configuration de campagne ne suppose rien de ses listes
  qui grandissent** (`runs`, `substituted`, `interruptions`) : la
  supposition `runs: []` a fait rougir les deux premières PR de run (#275).
- **Remettre l'arbre sur `origin/main` juste avant chaque `agent-run`** :
  entre deux tours, `main` avance par les fusions des runs, et le refus du
  09/12 à 18 h 08 vient de là.
- **Recompter les incidents dans les journaux versionnés plutôt que de les
  reprendre d'un carnet** : le carnet note 4 réponses 503, mais
  `gateway.jsonl` en contient 13 sur trois runs, et des 429 dans les cinq.
- **Noter `/usage` avant et après chaque run, dès le premier** : sans ces
  relevés, la consommation de quota d'un run de la phase C est inconnue.

## Vérifier soi-même

```sh
for c in claude-code-without-framing antigravity-cli-without-framing; do for r in 01 02 03 04 05; do
  node -e "const d=require('./candidates/$c/run-$r/provenance/agent-run.json');console.log('$c run-$r',d.startedAt,d.durationMs,d.outcome.kind,d.stoppedAtCeiling,d.exitCode)"
done; done
```

Résultat observé sur `main` à `06960d6` (abrégé) :

```
claude-code-without-framing run-01 2026-12-08T23:15:44.837Z 895324 run false 0
…
antigravity-cli-without-framing run-05 2026-12-10T11:23:15.190Z 597495 run false 0
```

Les dix lignes ont `run false 0`.

```sh
for r in 01 02 03 04 05; do echo "run-$r $(grep -o '"status":[0-9]*' candidates/antigravity-cli-without-framing/run-$r/provenance/gateway.jsonl | sort | uniq -c | tr '\n' ' ')"; done
```

Résultat observé sur `main` à `06960d6` :

```
run-01   55 "status":200   12 "status":429
run-02   57 "status":200    8 "status":429    4 "status":503
run-03   52 "status":200   11 "status":429    8 "status":503
run-04   55 "status":200    6 "status":429    1 "status":503
run-05   58 "status":200   11 "status":429
```

```sh
gh pr view 273 --json mergeCommit,mergedAt -q '"\(.mergeCommit.oid[0:7]) \(.mergedAt)"'
```

Résultat observé : `402969c 2026-12-09T12:43:44Z`.

## Pour aller plus loin

- #239, phase D : la mesure de ces dix candidats au même commit, avec cinq
  références intercalées, dans l'ordre de `prompts/as-is/campaign.json`.
- ADR 0010 : pourquoi un candidat se fusionne en merge commit.
- Limite connue : le dernier développement sur le compte de campagne date du
  08/12 au soir, heure exacte non notée, à confirmer par Karim. Aucune
  session de développement sur ce compte pendant la phase C (carnet).
- Limite connue : les captures AI Studio d'avant et d'après ne sont pas
  versionnées. La consommation du quota de Google se relit seulement dans
  `gateway.jsonl`.
