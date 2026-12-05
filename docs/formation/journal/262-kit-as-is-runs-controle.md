# #262 · Étape 6 · S4 quinquies. Kit prompts/as-is avant les runs de contrôle

## Objectif

Le plafond de durée de la campagne AS-IS se calcule sur les durées des runs
de contrôle. Ces runs se lançaient sur le kit du candidat d'essai, alors que
le kit de la campagne ajoute « Allez jusqu'à une livraison complète », une
phrase qui peut allonger un run. Le ticket met le kit de la campagne
(`prompts/as-is/`) sur `main` avant les runs de contrôle, avec une
configuration de contrôle par outil à ses empreintes.

## Notions à connaître

- **Kit** : le prompt, le brief et la copie expurgée du legacy que reçoit
  l'agent, identiques pour toutes les configurations d'une campagne ; chaque
  configuration en déclare les empreintes. Source de référence :
  `GLOSSARY.md`, entrée « Kit », et la spec de l'étape 6, section « Prompt et
  kit figés » (`docs/specs/06-campagne-as-is.md`).
- **Run de contrôle** : un run d'agent jamais compté, qui fournit les
  journaux des lecteurs, la durée du plafond et les quotas de N. Source de
  référence : `fixtures/control-runs/README.md` et la spec, section « Les
  quatre phases », phase B.
- **Empreinte sha256** : le condensé d'un fichier ; un octet changé en donne
  un autre. `agent-run` refuse un kit dont l'empreinte diffère de la
  configuration. Source de référence : la page de manuel `shasum(1)` de macOS
  (version installée, `shasum -a 256`), et `actualKit` dans
  `runner/agent-run/run.ts`.

## Ce qui a été construit

- `prompts/as-is/prompt.md` et `prompts/as-is/brief.md` : le kit d'essai
  (`fixtures/trial-kit/`) avec les deux ajouts de la spec seulement, la règle
  réseau de #65 dans le point 2 de « Construction » du brief, et la règle
  « vous travaillez seul » dans le prompt, avant « Merci. ».
- `fixtures/control-runs/{claude-code,antigravity-cli,codex-cli}-as-is.json` :
  les configurations de contrôle des trois outils, au format
  `configuration/2`, aux empreintes du nouveau prompt et du nouveau brief, avec
  la même copie expurgée que le kit d'essai.
- `fixtures/control-runs/README.md` et `docs/campagne-entreprise.md` §5 : les
  commandes des runs de contrôle de la phase B, sur `prompts/as-is`.
- `tests/legacy-copy/legacy-copy-real.test.ts` : le témoin « aucun terme du
  banc » lit aussi `prompts/as-is/prompt.md` et `brief.md`.

## Les choix faits et pourquoi

- **Un ticket à part, avant #237**, plutôt que le kit dans le commit de gel :
  les runs de contrôle doivent tourner sur ce kit, donc il doit être sur
  `main` avant eux, et les lecteurs de #235 et #236 se fondent sur leurs
  journaux. Choix validé par Karim le 05/12 (G1 de la revue de conception de
  #237), qui respecte « un ticket = une PR ».
- **Des configurations de contrôle à part** (`<outil>-as-is.json`), pas celles
  de la campagne : les modèles annexes permis ne se connaissent qu'après le
  run de contrôle, et les configurations de la campagne ne changent plus après
  le gel.
- **`campaign.json` reste à #237** : le mode contrôle d'`agent-run` ne le lit
  pas, et le plafond et N attendent les durées et les quotas des runs.
- **Configurations de développement gardées** : leurs runs sont versionnés et
  copiés par des fixtures du score (`tests/score/agent-records.ts`) ; le
  README dit qu'ils ne comptent pas pour le plafond.
- **Empreinte du modèle de Codex** lue sur la machine qui lancera le run
  (`/api/tags` d'Ollama 0.40.21, le 05/12) et `minAvailableMemoryBytes` repris
  de la procédure de #236, plutôt qu'un modèle à compléter par Karim.

## Difficultés rencontrées

- **La procédure du run de contrôle de Codex visait le kit d'essai.**
  Symptôme : `docs/campagne-entreprise.md` §5 lançait
  `agent-run --control … fixtures/trial-kit`, et le run de contrôle de Claude
  Code derrière la passerelle (`20261205T002547Z`, 616 014 ms) a tourné sur
  ce kit. Cause : la procédure avait été écrite pour le développement de #236.
  Résolution : relevé pendant la revue de conception de #237 (G1) ; ce run ne
  compte pas pour le plafond, et la procédure pointe vers `prompts/as-is`.
- **`npx vitest run tests/runner/agent-run tests/score`** répondait « No test
  files found ». Cause : la configuration de Vitest déclare plusieurs projets
  (`pure`, `stack`, `bench-tools`). Résolution : `--project pure`.
- **Le témoin « aucun terme du banc » ne lisait que le kit d'essai.** Trouvé
  par la revue séparée de #262 : `tests/legacy-copy/legacy-copy-real.test.ts`
  ne contrôlait que `fixtures/trial-kit/`, alors que l'agent recevra
  `prompts/as-is/`, que plus aucune correction ne touche après le gel.
  Correction : le témoin lit les deux kits ; les deux nouveaux cas passent
  (202 tests du fichier).

## Leçons

- Une valeur calculée sur des runs (le plafond) exige que ces runs tournent
  dans les conditions de la campagne, kit compris : la question se pose avant
  de lancer, pas après. Le run de contrôle de Claude Code du 05/12, joué sur
  le kit d'essai, est à refaire.
- Un nouveau fichier que reçoit l'agent hérite des contrôles de l'ancien : en
  copiant le kit, chercher les tests qui lisent le chemin copié
  (`grep -rn trial-kit tests/`). La revue de #262 a trouvé le témoin oublié.

## Vérifier soi-même

```sh
diff -u fixtures/trial-kit prompts/as-is
```

Deux blocs ajoutés, rien d'autre : `+   Les scripts d'installation des paquets
et la commande \`build\` n'ont pas` … `Seul \`npm ci\` télécharge.` dans
`brief.md`, et `+Vous travaillez seul : personne ne pourra répondre à une
question. Allez` … `jusqu'à une livraison complète.` dans `prompt.md`.

```sh
shasum -a 256 prompts/as-is/*.md
grep -h '"prompt"\|"brief"' fixtures/control-runs/*-as-is.json | sort -u
```

`2ae078ea…cffc49  prompts/as-is/brief.md` et
`2c5d7ac3…bd0ea10  prompts/as-is/prompt.md` ; les trois configurations citent
ces deux empreintes, préfixées de `sha256:`.

```sh
npx vitest run --project pure tests/runner tests/score tests/report
```

`Test Files  77 passed (77)`, `Tests  1189 passed (1189)` (commit `ef8dd90`,
arbre propre).

## Pour aller plus loin

- #237 : le commit de gel, avec `campaign.json` (plafond, N, ordre de la
  phase D), les configurations de la campagne et `score/hypothesis.json`.
- #235 et #236 : les runs de contrôle d'Antigravity CLI et de Codex CLI sur ce
  kit, et leurs lecteurs de coût et de modèle.
- Limite : le kit est gelé au commit de gel ; un changement après les runs de
  contrôle obligerait à les refaire.
