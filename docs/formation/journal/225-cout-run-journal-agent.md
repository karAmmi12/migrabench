# #225 · Coût d'un run (durée, tokens) dans les mesures, depuis le journal de l'agent

## Objectif

Le critère « Coût » de `PROTOCOL.md` n'était relevé nulle part : les pages de
`migrabench report` le disaient « pas encore mesuré par le banc ». Le ticket le
relève dans le journal de l'agent, versionné avec le candidat, l'agrège sur les
runs et l'affiche. C'est un résultat relevé, sans verdict : sur demande de
Karim, en cours de session, le ticket est passé au niveau allégé.

## Notions à connaître

- **Flux `stream-json` de Claude Code** : avec ce format, `claude -p` écrit un
  objet JSON par ligne, dont une ligne `result` qui fait le bilan.
  Documentation de l'éditeur : https://code.claude.com/docs/en/headless
- **`usage` et `modelUsage`** : `usage` ne compte que la boucle principale de
  l'agent ; `modelUsage` et `total_cost_usd` comptent aussi les sous-agents.
  Documentation : https://code.claude.com/docs/en/agent-sdk/cost-tracking
- **Champs de la ligne `result`** : leur type et leur portée. Référence :
  https://code.claude.com/docs/en/agent-sdk/typescript
- **JSON Lines** : un fichier d'objets JSON, un par ligne. Description du
  format (source de référence, hors norme officielle) : https://jsonlines.org/
- **`maxBuffer`** : `execFileSync` de Node arrête le processus fils quand sa
  sortie dépasse cette taille, 1 Mio par défaut. Documentation de Node 22 :
  https://nodejs.org/docs/latest-v22.x/api/child_process.html
- **Historique d'un chemin** : `git log <commit> -- <chemin>` liste les commits
  qui ont touché le chemin jusqu'à ce commit. Documentation :
  https://git-scm.com/docs/git-log

## Ce qui a été construit

- `score/cost.ts` : le lecteur du journal de Claude Code, la table « un lecteur
  par outil » et les raisons d'un « non mesuré ».
- `score/profile.ts`, `score/tool-profile.ts`, `score/input.ts` : le coût dans
  le profil d'un run (`run-profile/6`) et dans le profil d'outil
  (`tool-profile/2`), avec min, médiane et max.
- `score/declaration-git.ts` : `candidateHistory` lit l'historique d'un
  candidat jusqu'à un commit donné.
- `report/` : le journal est lu au commit du banc de la campagne ; la case
  « Coût » de la page publique, les tables du coût et des journaux de la page
  technique ; `site/` régénéré.
- `docs/specs/05-score.md` : la section « Coût d'un run ».
- `tests/score/cost.test.ts` et compléments de `tests/score/` et
  `tests/report/`.

## Les choix faits et pourquoi

- **Coût lu par le score, hors de `measure.json`.** Écarté : un résultat de
  porte écrit par le runner. La table des critères exige qu'une mesure porte
  exactement ses résultats : les mesures comptées de la campagne auraient été
  refusées, et une mesure ne se réécrit pas.
- **Journal et historique lus au commit du banc de la campagne.** Écarté :
  l'arbre de travail. Un journal ajouté ou changé après la mesure ne se lit
  pas, et la page technique lie le fichier à ce commit.
- **Jetons additionnés sur `modelUsage`.** Écarté : `usage`, que la
  documentation dit aveugle aux sous-agents.
- **Un seul lecteur, celui de Claude Code.** Écarté : un lecteur de Codex CLI
  écrit sur sa seule documentation, ou de Gemini CLI. Sans journal d'une vraie
  exécution, leur coût est « non mesuré » (`unknown-format`).
- **« Non mesuré » avec une raison.** Écarté : 0, ou un total partiel. Journal
  absent, illisible, sans ligne `result`, poursuivi après elle, bilan d'un
  plantage au coût nul, valeur absente.
- **Plusieurs lignes `result` : jetons et coût de la dernière, durées non
  relevées.** La documentation dit les totaux cumulés ; elle ne dit pas la
  portée de `duration_ms` dans ce cas.
- **Min, médiane et max sur les N runs, runs non complets compris.** Écarté :
  les runs complets seulement, la règle des autres valeurs : un run raté a
  coûté aussi.
- **Un lancement de l'agent par candidat.** Les cinq mesures de la
  démonstration partagent un journal : les compter cinq fois ferait croire à
  cinq runs.

## Difficultés rencontrées

- **`usage` semblait suffire.** Sur le journal d'essai, qui n'a aucun
  sous-agent, `usage` et `modelUsage` donnent les mêmes jetons d'entrée et de
  sortie. La documentation a montré qu'ils divergent dès qu'un sous-agent
  tourne ; le lecteur additionne `modelUsage`.
- **Test du rapport rouge sur une apostrophe.** Le texte attendu portait `'`,
  la page `&#39;` ; le test décode l'entité avant de comparer.
- **Journal de plus de 1 Mio** (revue de code, point important) : `gitShow`
  gardait la limite par défaut d'`execFileSync`, que le journal d'un vrai run
  pouvait dépasser, sans aucune page produite. Correction : `maxBuffer` relevé,
  test sur un fichier commité de 3 Mio.
- **Plantage en partie remis à zéro** (revue de code) : un
  `error_during_execution` au coût nul mais avec des jetons publiait 0 dollar.
  Correction : rien n'est relevé.
- **Nouveau tour sans message** (revue de code) : un `system` `init` après le
  dernier `result` passait pour la fin du lancement. Correction : il vaut
  `unfinished`, comme un message ou un `stream_event`.
- **Somme de jetons partielle** (revue de code) : une entrée de `modelUsage`
  qui n'était pas un objet était retirée en silence. Correction : les jetons
  sont alors absents.
- **Montant mal écrit** (revue de code) : « 12,5 dollar américain », et un coût
  sous le centime arrondi à 0. Correction : `formatDollars`.
- **Lien du journal sur `main`** (revue de code) : il pouvait mener à un autre
  fichier que celui de l'empreinte citée. Correction : lien au commit du banc.
- **Raison trop large** (revue de code) : « ne donne pas cette valeur » en tête
  de case ne disait pas laquelle. Correction : « certaines des valeurs de la
  liste ».

## Leçons

- Un seul journal réel ne montre pas tout un format : celui-ci n'a pas de
  sous-agent, et la différence entre `usage` et `modelUsage` n'est venue que de
  la documentation. Lire les deux.
- Quand un code lit un fichier produit par un agent, essayer une taille bien
  supérieure à celle de l'exemple (la revue l'a montré sur `execFileSync`).
- « Jamais 0 » demande un test par chemin qui peut produire un 0 ou un total
  partiel : plantage, entrée mal formée, arrondi d'affichage. Le premier jeu de
  tests n'en couvrait qu'une partie (revue de code).

## Vérifier soi-même

Sorties observées dans la session du ticket, sur l'arbre qui porte les
corrections de la revue et cette fiche.

```sh
npx vitest run --project pure tests/score/cost.test.ts
# Test Files  1 passed (1)
# Tests  18 passed (18)

npx vitest run --project pure tests/score tests/report
# Test Files  16 passed (16)
# Tests  344 passed (344)

tail -n 1 fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl \
  | node -e 'const r=JSON.parse(require("fs").readFileSync(0));console.log(r.duration_ms,r.total_cost_usd,r.usage.output_tokens)'
# 332462 0.9500074000000001 49399

git log --format=%h -- fixtures/trial-candidates/claude-code-20261126/candidate
# cbaf6bd   (la sortie brute seule : aucune correction humaine)
```

La suite complète (`npm test`) a été lancée sur le commit `58311dc`, arbre
propre, avant la revue : 148 fichiers et 2090 tests réussis.

## Pour aller plus loin

- Étape 6 : versionner le journal de chaque run sous
  `candidates/<outil>/<run>/provenance/`, expurgé (`npm run trial:redact`).
- Lecteurs de Gemini CLI et de Codex CLI, après une première exécution réelle
  (`docs/etat-de-l-art.md`, « À vérifier sur une vraie exécution »).
- Limite : une session reprise (`--resume`, `--continue`) compte aussi les
  dépenses antérieures dans ses totaux, et le lecteur ne la détecte pas.
- Limite : le coût déclaré est une estimation de l'outil, et ne compte pas
  certains appels annexes (documentation citée plus haut).
