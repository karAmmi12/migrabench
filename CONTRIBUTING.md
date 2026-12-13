# Guide de contribution

Les règles de travail sont dans [CLAUDE.md](CLAUDE.md), les licences dans
[LICENSING.md](LICENSING.md). Ce guide dit comment mettre le site en ligne et
comment le retirer.

## Mettre le site en ligne

Seul le dossier `site/` de `main` est publié, par le workflow
[`pages.yml`](.github/workflows/pages.yml). Les conditions à remplir avant
sont dans la [spec de l'étape 6](docs/specs/06-campagne-as-is.md), section
« GitHub Pages ». **Une mise en ligne est traitée comme irréversible** : voir
« Ce que la dépublication ne retire pas ».

1. Sur GitHub : **Settings**, **Pages**, « Build and deployment », **Source** :
   choisir **GitHub Actions**
   ([documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)).
   Ne pas choisir « Deploy from a branch » : ce mode ne sert que la racine du
   dépôt ou `/docs`, jamais `site/`.
2. Lancer la première mise en ligne :

   ```sh
   gh workflow run pages.yml --ref main
   ```

3. Ouvrir l'adresse du site : la page d'accueil mène aux autres pages par des
   liens, sans redirection.

Ensuite, chaque fusion sur `main` qui change `site/` met le site à jour.

## Dépublier le site

Dans cet ordre :

1. Arrêter le workflow. Sans cela, la prochaine fusion qui change `site/`
   remettrait le site en ligne :

   ```sh
   gh workflow disable pages.yml
   ```

2. Sur GitHub : **Settings**, **Pages**, menu à côté de « Your site is live
   at », **Unpublish site**. Le site n'est plus servi
   ([documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site)).
3. Pour désactiver Pages tout à fait : même écran, **Source** : choisir
   **Deploy from a branch**, puis la branche **None**, et **Save**
   ([documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/deleting-a-github-pages-site)).
4. Ouvrir l'adresse du site et celle de `public.html`, et vérifier qu'elles ne
   répondent plus.

Pour remettre en ligne : `gh workflow enable pages.yml`, puis « Mettre le site
en ligne ».

### Ce que la dépublication ne retire pas

- les copies déjà faites par d'autres : téléchargements, captures, archives
  du web ;
- les caches des moteurs de recherche, jusqu'à leur mise à jour ;
- l'historique public du dépôt : les pages de `site/`, leurs versions
  passées et les mesures y restent lisibles.
