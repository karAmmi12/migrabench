# #316 · Étape 7 · S7. Second gel G2

## Objectif

G2 fige le kit de cadrage avant les dix runs cadrés comptés. Le ticket se fait
en trois PR (préparation, G2, après G2) ; cette fiche raconte la première. Elle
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

## Leçons

- Avant d'étendre un fichier, chercher qui le surveille : la contradiction se
  voyait dans la liste blanche, pas dans l'issue.
- Un relevé doit dire de quoi il est le relevé, et le vérifier : la marge de
  décembre était juste, mais pour d'autres images.
- Un test écrit avec le code se prouve par mutation : sans elle, rien ne montre
  qu'il sait échouer.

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

## Pour aller plus loin

- La suite du ticket : la mesure du témoin, les trois relevés de mémoire, puis
  la PR de G2.
- `docs/adr/0016` : la nouvelle campagne et le second gel.
- Limite connue : trois relevés de mémoire ne bornent pas la part du système
  pendant un run. L'arrêt de la campagne sur un arrêt pour mémoire reste la
  protection.
- Limite connue : un témoin dans les fourchettes ne prouve pas que le compte est
  sans effet.
