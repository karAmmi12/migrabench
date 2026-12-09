# #279 · CLAUDE.md : ne jamais supprimer un worktree

## Objectif

Plusieurs worktrees du dépôt vivent sur la machine de Karim
(`migrabench-130`, `migrabench-review`, `migrabench-runs`, ce dernier servant
aux runs de la phase C). Rien dans `CLAUDE.md` n'interdisait à un agent de
les supprimer. Le ticket ajoute la règle : un agent peut remettre un worktree
sur `origin/main`, jamais le supprimer.

## Notions à connaître

- **Worktree Git** : une copie de travail supplémentaire attachée au même
  dépôt, avec sa propre `HEAD` et ses propres fichiers. `git worktree list`
  les liste, `git worktree remove` en supprime un (refusé sur un worktree
  modifié, sauf avec `--force`). Source de référence : la page de manuel
  `git-worktree` de Git 2.52.0 installée sur la machine (`man git-worktree`,
  sections `list` et `remove`).
- **`git switch --detach <point>`** : place la copie de travail sur un
  commit sans branche (HEAD détachée). La commande refuse de basculer si
  elle devait écraser une modification locale. Source de référence : la page
  de manuel `git-switch` de Git 2.52.0 (`man git-switch`, option
  `--detach`), et l'essai décrit dans « Difficultés rencontrées ».

## Ce qui a été construit

- `CLAUDE.md`, section « Règles propres à ce projet » : la règle « Ne jamais
  supprimer un worktree », avec la commande qui remet un worktree sur
  `origin/main`, et la conduite à tenir devant un worktree qui a des
  changements non committés.

## Les choix faits et pourquoi

- **Section « Règles propres à ce projet »**, plutôt que « Travail
  autonome » : c'est la section des interdits propres au dépôt, que l'agent
  respecte quel que soit son degré d'autonomie.
- **La commande écrite en entier** (`fetch` puis `switch --detach
  origin/main`), plutôt que la seule expression « remettre sur
  `origin/main` » : les worktrees existants sont en HEAD détachée, et un
  `git reset --hard` effacerait les changements locaux, ce qui revient à
  perdre l'état que la règle protège. `switch` refuse au contraire d'écraser
  une modification locale.
- **Un worktree modifié n'est pas touché, l'agent le signale** : ajout à la
  formulation demandée, pour la même raison. Décision écrite dans l'issue
  au moment où elle a été prise.

## Difficultés rencontrées

- Premier essai du refus de `git switch` dans un dépôt jetable : `fatal :
  référence invalide : main`. Cause : la branche par défaut de `git init` sur
  la machine ne s'appelle pas `main`. Résolution : relire le nom avec
  `git branch --show-current` ; le second essai a montré le refus attendu
  (« Vos modifications locales aux fichiers suivants seraient écrasées par
  l'extraction », code de sortie 1) et le fichier local intact.

## Leçons

- Une règle qui nomme une action (« remettre sur `origin/main` ») gagne à
  donner sa commande exacte, vérifiée par une vraie exécution : sinon chaque
  agent choisit la sienne, et `reset --hard` détruirait ce que la règle
  protège. Montré par l'essai de `git switch` de ce ticket.
- Un essai dans un dépôt jetable ne suppose pas le nom de la branche par
  défaut : le premier essai a échoué sur `main`.

## Vérifier soi-même

```sh
grep -n "Ne jamais supprimer un worktree" CLAUDE.md
```

Résultat observé : une ligne, dans la section « Règles propres à ce projet ».

```sh
d=$(mktemp -d) && cd "$d" && git init -q r && cd r && echo a>f && git add f \
  && git commit -qm a && echo b>f && git commit -qam b \
  && git worktree add -q --detach ../w HEAD~1 && echo local>../w/f \
  && git -C ../w switch --detach "$(git branch --show-current)"; echo "exit=$?"; cat ../w/f
```

Résultat observé : le refus de basculer (« Vos modifications locales … seraient
écrasées par l'extraction »), `exit=1`, puis `local`.

## Pour aller plus loin

- La règle ne protège que si l'agent la lit : un hook de Claude Code
  pourrait refuser `git worktree remove` (limite connue, non traitée).
- Point suivant de la même session : aligner le motif de route de
  `report/quota.ts` sur `score/model-routes.ts`.
