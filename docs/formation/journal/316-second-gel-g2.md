# #316 · Étape 7 · S7. Second gel G2

## Objectif

G2 fige le kit de cadrage avant les dix runs cadrés comptés. Le ticket se fait
en trois PR (préparation, G2, après G2) ; cette fiche raconte la première, puis la mesure du témoin de compte et la
correction de sa comparaison, dans une PR à part. La première
prépare ce que G2 suppose déjà prouvé : le témoin de compte peut être mesuré
sans jamais compter, une campagne cadrée va du dépôt au verdict, et la marge de
mémoire se lit sur les images du kit.

## Notions à connaître

- **`GITHUB_REF`** : la branche ou le tag qui a déclenché un workflow. Le
  témoin est refusé si elle vaut `refs/heads/main`. Source : documentation de
  GitHub
  (https://docs.github.com/en/actions/reference/workflows-and-actions/variables).
- **Empreinte d'un fichier dans Git** : `git hash-object` la calcule sur le
  contenu seul. La liste blanche s'en sert pour n'autoriser qu'une version.
  Source : documentation de Git (https://git-scm.com/docs/git-hash-object).
- **`MemAvailable`** : la mémoire que Linux estime disponible sans échanger sur
  le disque. Le relevé en tire la part du système. Source : documentation du
  noyau (https://www.kernel.org/doc/html/latest/filesystems/proc.html).
- **Sauvegarder une image** : `docker image save` écrit une image dans une
  archive tar. Source : documentation de Docker
  (https://docs.docker.com/reference/cli/docker/image/save/).
- **Contexte de construction** : les fichiers qu'une construction d'image peut
  lire, moins `.dockerignore`. Ici, c'est la racine du dépôt. Source :
  documentation de Docker (https://docs.docker.com/build/concepts/context/).
- **Identifiant d'objet Git** : le même contenu donne le même identifiant, pour
  un fichier comme pour un dossier entier. Source : Pro Git
  (https://git-scm.com/book/en/v2/Git-Internals-Git-Objects).

## Ce qui a été construit

- `scripts/candidate-input.ts` : l'entrée `candidate` de « Mesures » accepte
  aussi le run du témoin de compte, terminé, aux conditions conformes, et
  seulement depuis une autre branche que `main`.
- `scripts/score-allowlist.ts` : la nouvelle version de ce fichier, épinglée.
- `scripts/account-witness.ts` : les trois indicateurs du témoin face aux
  fourchettes de décembre ; Lighthouse, durée et jetons à côté, sans arrêter.
- `scripts/provided-stack-margin.ts` : la marge de mémoire de trois relevés, le
  pire comptant. `scripts/provided-stack-memory.ts` refuse d'abord des images
  autres que celles du kit.
- `tests/support/framed-campaign.ts` et
  `tests/report/framed-campaign-replay.test.ts` : une campagne cadrée entière
  sur un clone jetable, lue par `report/load.ts` jusqu'au verdict.
- `docs/specs/07-cadrage.md` : les modifications du 30/12/2026.
- `fixtures/control-runs/claude-code-account-witness/20261230T121426Z/provenance/measure/` :
  la mesure du témoin, ses bruts, leur origine et la comparaison à décembre.
- `scripts/image-sources.ts` : la liste fermée des sources des images, dérivée de
  `docker-compose.yml`, de la construction de l'image d'exécution et des Dockerfiles, et leur identifiant à un commit.

## Les choix faits et pourquoi

- **Une version épinglée de l'entrée**, plutôt qu'une branche jamais fusionnée :
  le code qui sert à la mesure reste dans `main`, et toute autre version échoue
  encore.
- **Le refus sur `main` est dans l'entrée**, plutôt que dans `measures.yml` : le
  workflow est surveillé entre les deux gels, et un seul fichier change.
- **Aucun changement de `score/`** : les indicateurs du témoin viennent de
  fonctions déjà exportées. Un test les compare à ceux des dix runs de décembre.
- **Une valeur meilleure que la fourchette arrête aussi** : le témoin cherche un
  écart, pas une baisse.
- **Le clone de répétition part d'un commit fixe** (`012732af`), plutôt que de la
  tête : les vrais runs cadrés n'y entreront pas en conflit avec les copies.
- **Pas de mesure des runs de contrôle cadrés avant G2** : elle montrerait
  l'effet du cadrage pendant que le kit peut encore changer.
- **Comparer les sources des images**, plutôt que l'empreinte de contexte ou un
  témoin publié « non évaluable » : l'empreinte change à chaque commit, et un
  témoin non évaluable ne dirait rien du compte. Validé par Karim le 30/12.
- **Une liste dérivée, fermée et écrite dans la spec**, plutôt que choisie à la
  main : la règle a changé après lecture des valeurs, donc rien ne doit pouvoir
  y être choisi pour le résultat. Une forme illisible est refusée.
- **Les bruts dans le dépôt**, par exception à l'ADR 0005 et à la demande de
  Karim : l'artefact expire le 06/01/2027. Compressés, ils font 4 613 400 octets.

## Difficultés rencontrées

- Deux règles de la spec se contredisaient : étendre l'entrée `candidate` avant
  G2, et ne changer aucun chemin de mesure entre G1 et G2. Trouvé à la revue de
  conception ; tranché par Karim (version épinglée).
- Lancée sur `main`, la mesure du témoin aurait été comptée. Trouvé en lisant
  `measures.yml` à la revue de conception ; l'entrée la refuse.
- Le relevé de mémoire mesurait les images présentes, sans les comparer à
  celles du kit : le relevé versionné porte sur d'autres images. Trouvé à la
  revue de conception ; le script refuse maintenant avant d'arrêter la pile.
- Première version de ce refus : la pile de mesure n'était remontée que si
  `docker compose stop` réussissait. Trouvé en relisant le diff ; la remontée
  est maintenant due dès la tentative d'arrêt.
- Les tests de la comparaison du témoin ont été écrits avec le code, donc jamais
  vus rouges. Rattrapé par six mutations du script : cinq font échouer les
  tests, la sixième est équivalente (un run non complet a déjà deux indicateurs
  sans valeur).
- La vraie mesure du témoin est sortie « non évaluable », pour l'empreinte de
  contexte seule. Cause : elle couvre presque tout le dépôt, et le témoin se
  mesure forcément à un commit plus récent que décembre. Les tests de la
  première PR ne pouvaient pas le voir : ils copiaient une mesure de décembre,
  avec son empreinte. Correction : comparer les sources des images, test rouge
  sur la vraie mesure.
- Une première vérification des sources rendait un diff vide sans rien
  comparer : zsh avait lu la liste des chemins comme un seul chemin. Vu grâce à
  la commande suivante, qui échouait sur cette même liste ; refaite chemin par
  chemin.
- Le nouveau test sur clone a dépassé son délai de 5 s quand 88 fichiers
  tournaient ensemble : il rejouait la campagne de décembre. Elle est maintenant
  lue hors du test.
- La liste des sources oubliait l'image d'exécution du candidat, que le banc
  construit hors de `docker-compose.yml`. Trouvé par la relecture de Gemini sur
  `f5676759`. Correction : son Dockerfile entre dans la dérivation, avec un
  témoin négatif, et la mesure doit citer cette image.
- Un seul des contextes avait un témoin négatif sur un clone, le legacy. Trouvé
  par la même relecture. Correction : un témoin pour le service d'archivage et
  un pour l'image d'exécution.
- La dérivation acceptait un cache de construction rempli depuis une autre image
  (`from=` ou `source=`). Trouvé par la même relecture. Correction : seules les
  options qui n'y versent aucun fichier sont acceptées.

## Leçons

- Avant d'étendre un fichier, chercher qui le surveille : la contradiction se
  voyait dans la liste blanche, pas dans l'issue.
- Un relevé doit dire de quoi il est le relevé, et le vérifier : la marge de
  décembre était juste, mais pour d'autres images.
- Un test écrit avec le code se prouve par mutation : sans elle, rien ne montre
  qu'il sait échouer.
- Une fixture copiée d'un vrai fichier garde aussi ce qui aurait dû changer :
  pour une règle qui compare deux commits, il faut une fixture de deux commits.
- Changer une règle après avoir lu les valeurs se dit dans la spec, avec les
  valeurs et la raison, et une raison qui vaut pour tout résultat.
- Une liste dérivée n'est complète que si l'on part de toutes les images que la
  mesure relève (`images`, `runtimeImage`), pas d'un seul fichier de composition.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/candidate-input.test.ts tests/verdict/account-witness.test.ts tests/provided-stack/memory-margin.test.ts tests/verdict/score-allowlist.test.ts
```

Observé à `86436fc5`, arbre propre : `Tests  86 passed (86)`.

```sh
MB_CANDIDATE=fixtures/control-runs/claude-code-account-witness/20261230T121426Z/candidate GITHUB_REF=refs/heads/main node scripts/check-candidate-input.ts
```

Observé à `86436fc5`, arbre propre : une ligne `::error::` qui finit par « the account
witness is never counted, and is measured from a branch other than main only »,
code 1. Avec `GITHUB_REF=refs/heads/x`, le candidat est accepté.

```sh
node scripts/score-allowlist.ts
```

Observé à `86436fc5`, arbre propre : `52 commits examined, 6 excluded (PR 270, 272)`.

```sh
node scripts/account-witness.ts fixtures/control-runs/claude-code-account-witness/20261230T121426Z/provenance/measure
```

Observé à `07d3d871`, arbre propre : `"outcome": "within"`, code 0. Une seule
ligne a `"within": false`, `cost cacheReadTokens`, 4 471 925 pour une fourchette
de 2 699 656 à 4 292 459 : elle est publiée et n'arrête pas.

## Pour aller plus loin

- La suite du ticket : les trois relevés de mémoire, puis
  la PR de G2.
- `docs/adr/0016` : la nouvelle campagne et le second gel.
- Limite connue : trois relevés de mémoire ne bornent pas la part du système
  pendant un run. L'arrêt de la campagne sur un arrêt pour mémoire reste la
  protection.
- Limite connue : un témoin dans les fourchettes ne prouve pas que le compte est
  sans effet.
