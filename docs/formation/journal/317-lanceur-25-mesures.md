# #317 · Étape 7 · S8. Lanceur des 25 mesures

## Objectif

Le lanceur de la phase D ne connaissait qu'un ordre, celui des quinze mesures
de l'AS-IS. La campagne du cadrage en a vingt-cinq, dans un ordre écrit au
second gel (#316). Le ticket fait lire au lanceur le kit qu'on lui donne,
refuse un ordre incomplet, et ajoute une répétition sur une branche, qui ne
compte jamais.

## Notions à connaître

- **Kit et ordre des lancements** : `campaign.json` porte `phaseD`, la suite
  des références et des candidats. Source : `docs/specs/07-cadrage.md`,
  « Mesure », point 3.
- **Lancer un workflow sur une branche** : `gh workflow run --ref` choisit la
  branche ou le tag dont la version du workflow tourne. Source : manuel de
  GitHub CLI (https://cli.github.com/manual/gh_workflow_run).
- **`GH_REPO`** : nomme le dépôt GitHub pour une commande qui le lirait sinon
  dans le dépôt local. Source : manuel de GitHub CLI
  (https://cli.github.com/manual/gh_help_environment).
- **Jobs simultanés** : GitHub limite le nombre de jobs qui tournent ensemble ;
  les autres attendent en file. Source : documentation de GitHub
  (https://docs.github.com/en/actions/reference/limits).
- **`.git/info/exclude`** : des fichiers ignorés dans un seul dépôt local, sans
  toucher à `.gitignore`. Source : documentation de Git
  (https://git-scm.com/docs/gitignore).

## Ce qui a été construit

- `scripts/phase-d-launches.ts` : `kitOrderProblem` (ordre complet),
  `startsOutOfOrder` (démarrages dans le désordre), et le journal au format 4,
  qui porte le kit, son empreinte et la branche d'une répétition.
- `scripts/launch-phase-d.ts` : `--kit` obligatoire pour `plan` et `launch`,
  la commande `rehearse`, et le signalement « Out of order » de `starts`.
- `tests/support/test-order.ts` : l'ordre de test et le dépôt jetable où le
  lanceur tourne sans modification.
- `tests/support/launcher-sandbox.ts` : le banc d'essai commun aux deux
  fichiers de tests du lanceur, sorti de `tests/launch-phase-d.test.ts`.
- `tests/launch-order.test.ts` et `tests/launch-framing-kit.test.ts`.
- `docs/campagne-entreprise.md` : les nouvelles commandes.
- `results/rehearsals/20261229-6de1ba47-launcher.launches.json` : le journal de
  la répétition réelle (exécution 52619195593).

## Les choix faits et pourquoi

- **`--kit` sans valeur par défaut**, plutôt que l'AS-IS par défaut : un oubli
  aurait lancé quinze mesures comptées de l'autre campagne.
- **Le journal porte l'empreinte du kit** : `resume` et `starts` refusent un
  kit qui a changé depuis le premier lancement.
- **Le contrôle de l'ordre complet est dans `scripts/`**, pas dans
  `score/kit-campaign.ts` : `score/` est protégé jusqu'au second gel (#325).
- **Un dépôt jetable pour l'ordre de test**, plutôt qu'une option qui lèverait
  des prérequis : le lanceur testé est celui qui servira.
- **Une commande `rehearse`**, plutôt qu'un lancement et un journal faits à la
  main : elle passe par le même code que `launch`.
- **Un désordre des démarrages est signalé, pas refusé** : c'est un fait
  relevé. Le rapport, qui le refuse encore, change dans #320.

## Difficultés rencontrées

- La forme du kit acceptait un ordre sans une configuration entière (20
  lancements), et des références toutes en tête. Trouvé avant le code, en
  essayant `checkKitCampaign` sur des ordres faux ; corrigé par
  `kitOrderProblem`.
- Le kit était lu avant le contrôle de l'arbre : sur un kit modifié, le lanceur
  sortait une trace brute au lieu de « the worktree is not clean ». Trouvé par
  un test rouge ; le kit se lit maintenant après ce contrôle, et une erreur de
  forme sort en une ligne.
- Le dépôt jetable ne démarrait pas : il manquait `oracle/`, puis le paquet
  `typescript`, que le lanceur charge par ses imports. Corrigé par la liste des
  fichiers de Git et un lien vers `node_modules`.
- Deux tests sans rapport ont dépassé leur délai de 5 s quand le projet `pure`
  tournait en trois parts parallèles avec d'autres commandes. Relancés sans
  parallélisme, ils passent. Les nouveaux tests du lanceur ont un délai de 60 s.
- La première CI de la PR a échoué (exécution 52615454122) sur un test existant
  du lanceur, coupé à 5 s après 5,2 s : il attend 2 s un faux outil qui ne
  répond pas, puis lance des dizaines de processus. Les nouveaux imports du
  lanceur ont été mesurés avant d'allonger le délai : environ 10 ms de plus par
  démarrage, donc pas la cause principale. Ce fichier a lui aussi 60 s.

## Leçons

- Un contrôle de forme ne dit rien de ce qui manque : il faut comparer à une
  liste venue d'ailleurs, ici les configurations versionnées.
- Ce qu'on lit avant un prérequis n'est pas couvert par lui : lire le kit après
  le contrôle de l'arbre garantit que c'est celui du commit du banc.

- La répétition réelle (exécution 52619195593, commit `6de1ba47`) confirme ce
  que les faux outils supposaient : le lanceur retrouve son exécution sur la
  branche, `starts` refuse d'écrire tant que la mesure n'a pas démarré puis lit
  son démarrage, et la mesure du candidat est en diagnostic, non comptée,
  terminée.
- Elle a pris 104,6 min de jobs, un peu plus que les 50 à 100 attendues. Au
  même coût, 25 lancements feraient environ 2 600 min, contre 2 500 prévues.
  C'est une seule exécution, pas une fourchette.
- Elle ne dit rien de la file d'attente, de l'espacement ni de la reprise : un
  lancement seul a démarré 20 s après sa création. Ces points ne sont prouvés
  que par les faux outils et par les quinze lancements de décembre.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/launch-order.test.ts tests/launch-framing-kit.test.ts tests/phase-d-launches.test.ts
```

Observé à `dd08c52f`, arbre propre : `Tests  50 passed (50)`.

```sh
node scripts/launch-phase-d.ts rehearse main /tmp/repetition.json
```

Observé à `dd08c52f`, arbre propre, code de sortie 1 :
`Refused: a rehearsal runs on a branch, never on main: main`.

```sh
node scripts/score-allowlist.ts | head -1
```

Observé à `dd08c52f`, arbre propre : `Allowlist of score/ holds from G1
e86130b96994b9d8d1f2adc5dd0dc110d9749825: 43 commits examined, 6 excluded (PR
270, 272).`

## Pour aller plus loin

- Pour #319 : l'artefact `measures-reference` contient aussi toutes les mesures
  comptées déjà versionnées, venues du checkout. Choisir la nouvelle par son
  identifiant d'exécution (`-ci<exécution>`), pas par son dossier.
- #319 : le plan réel, refait sur l'ordre du second gel, puis les 25
  lancements.
- #320 : le rapport accepte et affiche les démarrages dans le désordre.
- Limite : le lanceur n'empêche pas une fusion sur `main` pendant les
  lancements ; il s'arrête au premier lancement créé sur un autre commit.
