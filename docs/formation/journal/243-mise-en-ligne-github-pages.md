# #243 · Étape 6 · S11. Mise en ligne par GitHub Pages

## Objectif

La page publique et le guide sont versionnés dans `site/`, mais rien ne les
publie. Le ticket ajoute le workflow qui met `site/` en ligne depuis `main`,
écrit comment dépublier avant de publier, et vérifie les cinq conditions de la
spec de l'étape 6. L'activation de Pages reste le geste de Karim.

## Notions à connaître

- **Source de publication de Pages** : une branche ou un workflow. Une source
  « branche » ne sert que la racine du dépôt ou `/docs`. Source :
  [documentation de GitHub](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
- **`workflow_dispatch`** : lancement à la main d'un workflow, sur la branche
  ou l'étiquette choisie par la personne qui le lance. Source :
  [documentation de GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).
- **`pages: write` et `id-token: write`** : les deux permissions que demande
  `actions/deploy-pages`. La première crée le déploiement, la seconde prouve
  quelle branche le lance. Source :
  [README de l'action](https://github.com/actions/deploy-pages/blob/v5.0.1/README.md).
- **Dépublier** : retire le déploiement en cours ; une exécution réussie du
  workflow remet le site en ligne. Source :
  [documentation de GitHub](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site).

## Ce qui a été construit

- `.github/workflows/pages.yml` : un seul job, qui envoie `site/` tel quel et
  le met en ligne. Déclenché par un `push` sur `main` qui touche `site/`, ou à
  la main.
- `CONTRIBUTING.md` : mise en ligne, dépublication, et ce que la dépublication
  ne retire pas. `README.md` y renvoie.
- `report/wording.ts` et `report/public.ts` : la section « Projet indépendant »,
  au bas de la page publique et de chaque page du guide, avec son test dans
  `tests/report/as-is-page.test.ts` ; `site/` est régénéré.
- `docs/adr/0015-conditions-d-utilisation-et-publication.md` : la clause sur les
  noms d'Anthropic et la décision 11.
- `tests/pages-workflow.test.ts` : déclencheurs, permissions, dossier envoyé,
  refus des autres branches, et présence de la procédure.

## Les choix faits et pourquoi

- **Refuser toute autre branche dans le job** (`if: github.ref`), en plus des
  déclencheurs : `workflow_dispatch` peut viser n'importe quelle branche, et la
  spec veut qu'aucune branche ne puisse publier.
- **Publier les fichiers versionnés, sans les régénérer** : le test de
  régénération les compare déjà au générateur avant la fusion. Écarté :
  générer dans le workflow, qui demanderait d'installer les dépendances dans
  un job qui a le droit de publier.
- **Sans `actions/configure-pages`** : le site est déjà construit, et le README
  de `actions/deploy-pages` ne demande que l'envoi de l'artefact avant lui.
- **Arrêter le workflow avant de dépublier** : la spec ne cite que les
  réglages, mais la prochaine fusion qui change `site/` remettrait le site en
  ligne.
- **Publier les noms des outils et des fournisseurs, avec le doute écrit**
  (décision de Karim) : ils désignent ce qui a été mesuré. Écarté : demander
  d'abord l'accord d'Anthropic, ce qui suspendait la mise en ligne.
- **Pas de page d'accueil** : la spec n'en prévoit pas. L'adresse nue du site
  répondra 404, et `CONTRIBUTING.md` donne `public.html`.

## Difficultés rencontrées

- **Une comparaison trompeuse des Consumer Terms** : la copie archivée du
  10/12/2026 différait beaucoup de la page du jour, à date d'effet égale.
  Cause : Anthropic sert un texte propre à l'Espace économique européen, et
  l'archive avait capturé l'autre. Résolution : comparaison écartée, retour aux
  citations de l'ADR 0015, toutes retrouvées dans la version européenne.
- **Copies archivées refusées** : après quelques pages, l'archive du web a
  répondu 429. Pour les pages sans copie comparable, la preuve est la date
  affichée, quand il y en a une, et les citations.

## Leçons

- Des conditions d'utilisation peuvent dépendre du pays d'où on les lit :
  noter la version lue, pas seulement l'adresse et la date. La comparaison des
  Consumer Terms le montre.
- Relire les citations déjà relevées ne suffit pas : la page « Legal and
  compliance » contient, depuis au moins le 08/12/2026, une clause sur les noms
  d'Anthropic que l'ADR 0015 ne
  citait pas. Elle y est maintenant, avec la décision 11.

## Vérifier soi-même

Résultats observés au commit `ec94e4e`, arbre propre.

- `npm test -- tests/pages-workflow.test.ts` : 6 tests réussis (6 échecs au
  commit `f1d208c`, avant le workflow et le guide).
- `bash scripts/check-pinned-actions.sh .github/workflows` : aucune sortie,
  code 0.
- `npm run migrabench -- report`, puis `git status --porcelain` : quatre pages
  écrites, aucun fichier modifié.

## Pour aller plus loin

- #242 : la lecture non technique, après la mise en ligne.
- [ADR 0015](../../adr/0015-conditions-d-utilisation-et-publication.md) : à
  reprendre si la mise en ligne n'a pas eu lieu avant le 05/01/2027.
- Limite connue : chaque exécution sur `main` a son propre groupe de
  concurrence (#76). Deux fusions très proches pourraient se mettre en ligne
  dans le désordre ; relancer le workflow sur `main` suffit.
