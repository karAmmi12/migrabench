# #174 · Processus : alléger la fiche de formation et l'attente de la CI

## Objectif

La fiche de formation s'écrivait en deux temps : avant la PR, puis après sa
CI, avec un commit de report qui relançait la CI. Ce ticket l'écrit une seule
fois, allège les revues et l'attente de la CI, et fait vérifier en CI le
contenu qui sert au guide. Le banc lui-même (runner, oracle, portes) ne
change pas. Niveau allégé.

## Notions à connaître

- **Mots-clés de fermeture** : `Closes #174` dans le corps d'une PR ferme
  l'issue à la fusion. Le contrôle en tire la liste des fiches à vérifier.
  Documentation GitHub :
  [Linking a pull request to an issue](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue).
- **Bloc de code délimité** : un `#` écrit entre deux lignes de trois
  backticks n'est pas un titre. La ligne qui ferme le bloc utilise le même
  caractère que l'ouverture, au moins aussi longtemps, et ne porte pas de
  langage (« Closing code fences cannot have info strings »). Spécification :
  [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/#fenced-code-blocks).
- **`gh pr checks --watch`** : attend la fin des checks d'une PR, avec
  `--interval` en secondes entre deux relevés. La commande n'a pas d'option
  de délai maximal. [Manuel de `gh`](https://cli.github.com/manual/gh_pr_checks).
- **Signaux dans un programme Go** : `gh` est écrit en Go. Par défaut,
  `SIGHUP`, `SIGINT` ou `SIGTERM` arrêtent un programme Go. `SIGALRM` ne
  figure pas dans cette liste.
  [Documentation de `os/signal`](https://pkg.go.dev/os/signal#hdr-Default_behavior_of_signals_in_Go_programs).
- **`alarm` en Perl** : demande au système d'envoyer `SIGALRM` au processus
  après un nombre de secondes.
  [perlfunc `alarm`](https://perldoc.perl.org/functions/alarm).

## Ce qui a été construit

- **`scripts/training-sheet.ts`** : `SHEET_SECTIONS`, les huit sections du
  modèle, et `sheetProblems(markdown, ticket)`, qui liste les manquements
  d'une fiche : titre du ticket en première ligne, chaque section une fois et
  dans l'ordre, aucune autre section de niveau 2, et du contenu dans les
  choix, les difficultés et les leçons.
- **`scripts/check-training-sheet.ts`** : pour chaque ticket fermé par la PR,
  la fiche existe et `sheetProblems` ne relève rien. Chaque manquement sort
  en annotation `::error::`.
- **`.github/workflows/fiche-ticket.yml`** : commentaire et nom de l'étape.
  Le contrôle des cases cochées du plan de test ne change pas.
- **`.claude/skills/fiche-ticket/SKILL.md`** : une seule écriture, sans
  marqueurs ni report après la CI ; nouvelle section « Leçons ».
- **`.claude/skills/cloture-etape/SKILL.md`** : il cherchait les marqueurs ;
  il cherche maintenant la phrase que le skill écrit quand la session
  d'origine manque.
- **`CLAUDE.md`** : autonomie et conditions de fusion, nouvelle partie
  « Attente de la CI », revue séparée, remarques mineures.
- **`tests/training-sheet.test.ts`** : les règles de `sheetProblems`, et le
  script lancé sur une copie dans un dépôt temporaire, avec son propre
  journal.

## Les choix faits et pourquoi

- **Une section « Leçons » est ajoutée**, après « Difficultés rencontrées ».
  La demande veut des leçons non vides, et le modèle à sept sections n'en
  avait pas. Option écartée : prendre « Pour aller plus loin » pour les
  leçons. Cette section donne des pistes, pas ce qu'on a appris.
- **« Difficultés rencontrées » garde son titre** et couvre les erreurs
  rattrapées. Option écartée : la renommer, car les 65 fiches existantes
  portent ce titre et le guide s'en sert.
- **Les anciennes fiches ne sont pas réécrites.** Le contrôle ne lit que les
  fiches des tickets fermés par la PR. Leur ajouter des leçons après coup
  n'aurait pas de source.
- **Aucune section hors modèle.** C'est ce qui refuse un suivi de CI ajouté
  à une fiche, comme la section « Résultat de la CI de la PR » de la fiche
  #67. Option écartée : accepter les sections en plus.
- **Seules trois sections doivent avoir du contenu**, comme la demande les
  nomme. Un sous-titre, une puce nue ou un commentaire HTML ne comptent pas.
  « Aucune difficulté relevée pendant la session. » compte : le contrôle
  vérifie que la section est écrite, pas ce qu'elle vaut.
- **Une fiche pour les deux niveaux de rigueur.** `CLAUDE.md` demandait au
  niveau allégé une « fiche courte » à quatre rubriques, que le contrôle du
  modèle refuserait. Les 65 fiches existantes ont déjà les sept sections.
- **Seul un commentaire HTML qui commence sa ligne est retiré.** Un `<!--`
  cité au milieu d'une phrase effacerait sinon la suite de la fiche.
- **Sans revue séparée prévue, le niveau complet garde ses deux revues.** La
  demande retire seulement la revue de l'agent quand une revue séparée est
  prévue. Les conditions de fusion disent maintenant que cette revue est
  faite avant la fusion.
- **Attente bornée à 70 minutes**, au-dessus de la plus longue chaîne de
  `timeout-minutes` des workflows : 5 + 30 + 30 pour l'oracle puis sa preuve,
  5 + 60 pour l'étalonnage.
- **Un lanceur Perl d'une ligne** dans `CLAUDE.md`. `timeout` et `gtimeout`
  sont absents de la machine. Option écartée : un script du banc, pour une
  commande que seul l'agent lance.

## Difficultés rencontrées

- **Premier rouge pour une mauvaise raison.** Les tests échouaient sur
  `TypeError: sheetProblems is not a function`. Résolution : ajouter
  l'interface seule, sans règle. Le rouge suivant porte sur le comportement :
  `Tests  11 failed | 8 passed (19)`.
- **Fermeture de bloc trop large**, relevée à la revue. Dans un bloc ouvert
  par trois backticks, une ligne de trois backticks suivie de `sh` le
  fermait, et un titre cité ensuite comptait comme une section. Test rouge
  d'abord (`Tests  1 failed | 19 passed (20)`), puis la fermeture exige la
  marque seule.
- **Un délai qui ne bornait rien.** La première commande écrite était
  `perl -e 'alarm shift; exec @ARGV'`. Essayée sur `sleep`, elle sortait avec
  le code 142 et paraissait juste. Lancée sur `gh` 2.102.0, bloqué derrière
  un proxy local qui ne répond jamais, avec un délai de 5 s, `gh` tournait
  encore après 20 s. Résolution : Perl reste le processus parent, envoie
  `SIGTERM` à `gh` au délai et sort avec le code 124. L'erreur avait été
  committée (`b8b4587`) et corrigée avant la PR (`5462c94`).
- **Faux succès possible dans le lanceur.** Un processus tué par un signal a
  0 dans les bits de code de sortie (`$? >> 8`). Le lanceur rend 128 plus le
  numéro du signal.

## Leçons

- **Un essai sur un remplaçant ne prouve rien sur l'outil réel.** `sleep`
  meurt à `SIGALRM`, `gh` non. La règle « une vraie exécution » vaut pour
  l'outil nommé dans la commande.
- **Le cas à prouver d'un délai est le dépassement.** Une commande bornée
  qui finit à temps se comporte pareil, que le délai marche ou non. Il faut
  un témoin qui bloque.
- **Un contrôle de forme se passe sur les fichiers réels.** Lancé sur les 65
  fiches, `sheetProblems` montre que les `#` des blocs `sh` ne produisent
  aucun faux titre.
- **Relire les règles voisines d'un contrôle durci.** La « fiche courte » du
  niveau allégé et le contrôle des marqueurs de `/cloture-etape`
  contredisaient les nouvelles règles sans être cités dans la demande.

## Vérifier soi-même

Preuves obtenues au commit `5462c94`, arbre propre.

```sh
npm test -- tests/training-sheet.test.ts tests/test-plan-evidence.test.ts
```

`Test Files  2 passed (2)`, `Tests  48 passed (48)`.

```sh
npm run typecheck
```

`tsc --noEmit`, sans erreur.

```sh
PR_BODY="Closes #172" node scripts/check-training-sheet.ts
```

Code 1, sur une vraie fiche écrite avant ce ticket :
`::error::Fiche 172-numero-recopie-url-pas-fuite.md : section « ## Leçons » absente.`

Le témoin sur toutes les fiches de `5462c94` :

```sh
node --input-type=module -e '
import { readdirSync, readFileSync } from "node:fs";
import { sheetProblems } from "./scripts/training-sheet.ts";
const dir = "docs/formation/journal/", count = {};
for (const f of readdirSync(dir)) for (const p of sheetProblems(readFileSync(dir + f, "utf8"), parseInt(f))) count[p] = (count[p] ?? 0) + 1;
console.log(count);'
```

```
{
  'section « ## Leçons » absente': 65,
  'section « ## Résultat de la CI de la PR » hors du modèle': 1,
  'section « ## Hors étape » hors du modèle': 1
}
```

**Le lanceur borné.** Observé pendant la session avec `gh` 2.102.0, avant son
écriture dans `CLAUDE.md` (commit `5462c94`), par un script jetable qui
lançait le même code Perl :

| Cas | Observé |
|---|---|
| `gh` bloqué par un proxy muet, délai de 5 s | code 124 après 5,0 s, aucun `gh` restant |
| `gh pr checks 173`, checks terminés et verts | code 0 |
| `sh -c "exit 3"` | code 3 |
| `sh -c 'kill -KILL $$'` | code 137 |

Le texte de la commande, extrait de `CLAUDE.md` juste avant le commit
`5462c94` avec un délai de 20 s et la PR #173, a listé les checks verts et
rendu le code 0.

## Pour aller plus loin

- **Revue après la PR** : la fiche ne s'écrit qu'une fois. Les erreurs
  relevées par une revue séparée faite sur la PR, et leurs corrections, sont
  dans la PR. Le guide doit les y lire.
- **Limite du contrôle** : il juge la forme. Une section remplie d'une
  phrase creuse passe.
- **Limite** : un marqueur d'incertitude écrit dans une nouvelle fiche n'est
  plus cherché. La règle de provenance du skill l'interdit.
- **`/cloture-etape`** : il tient une fiche pour incomplète quand elle porte
  la phrase de la session d'origine manquante. Une fiche qui cite cette
  phrase mot pour mot serait signalée à tort.
