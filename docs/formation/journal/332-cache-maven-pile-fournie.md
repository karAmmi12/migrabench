# #332 · Cache Maven pour la construction de la pile fournie dans le job des deux piles

Niveau de rigueur : allégé (CI).

## Objectif

Le job `two-stacks` construit la pile fournie, dont le legacy se compile avec Maven. Chaque exécution repartait d'un dépôt Maven vide et dépendait de Maven Central. Au commit `6d510ce`, Maven Central n'a pas répondu et le job a échoué. La PR de G2 (#316) relance ce job : une panne ne doit pas la bloquer. Le ticket donne à la pile fournie un dépôt Maven gardé d'une exécution à l'autre, et prouve hors réseau qu'il suffit.

## Notions à connaître

- **Cache de montage de BuildKit** (`RUN --mount=type=cache`) : un dossier monté pendant une instruction `RUN`, gardé par le builder et jamais copié dans l'image : <https://docs.docker.com/reference/dockerfile/>.
- **Construction sans réseau** (`docker buildx build --network=none`) : les instructions `RUN` n'ont aucun accès au réseau. Avec `--output=type=cacheonly`, la construction ne produit aucune image : <https://docs.docker.com/reference/cli/docker/buildx/build/>.
- **Portée d'un cache de GitHub Actions** : une PR lit ses propres caches et ceux de `main`, mais pas ceux d'une autre PR. Un cache que rien n'a lu depuis 7 jours est supprimé : <https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching>.

## Ce qui a été construit

- `scripts/maven-cache.sh` : un troisième argument, `measure` (par défaut) ou `provided-stack`, choisit le Dockerfile lu et le cache de BuildKit visé.
- `scripts/provided-stack-offline-build.ts` : la construction témoin. Elle lance le stage Maven de la pile fournie avec `--network=none`, sans produire d'image.
- `.github/workflows/provided-stack.yml` : restauration, versement et construction témoin avant la construction de la pile fournie ; extraction et sauvegarde après, si aucun dépôt n'a été trouvé. Le workflow tourne aussi à la fusion sur `main`, sous les mêmes chemins.
- `tests/maven-cache.test.ts`, `tests/provided-stack/offline-build.test.ts` et `tests/provided-stack-workflow.test.ts` : les gardes du script, la construction témoin sous un faux `docker`, l'ordre et les conditions des étapes.

`application.Dockerfile` et le code d'`agent-run` ne changent pas.

## Les choix faits et pourquoi

- **Un cache propre à la pile fournie.** Écarté : verser le dépôt Maven du job des tests, déjà restauré par ce job et déjà présent sur `main`. Raison : la revue de conception de #311, validée par Karim, dit « jamais partagé avec la mesure ».
- **Le cache reste dans le workflow.** Écarté : une option de `agent-run --build-provided-stack`. Raison : les images figées à G2 viennent de cette commande, sur la machine de campagne. Elle ne sait rien du cache de la CI, et son code n'a pas bougé.
- **Clé : empreinte du `pom.xml` et de `application.Dockerfile`.** Écarté : le `pom.xml` seul, comme en #149. Raison : l'image Maven fixe la version des plugins par défaut ; c'est la limite écrite dans la fiche de #149.
- **Construction témoin avant la vraie construction.** Écarté : après. Raison : la vraie construction téléchargerait ce qui manque et cacherait un dépôt incomplet.
- **Workflow lancé aussi à la fusion sur `main`.** Écarté : un lancement à la main après chaque fusion. Raison : sans cache sur `main`, chaque nouvelle PR repart de Maven Central. Cela élargit l'arbitrage du cas 15 de #311 et coûte une exécution du job par fusion concernée ; c'est signalé dans la PR.

## Difficultés rencontrées

- **Témoin rouge qui passait à vide.** Le test « échoue quand la construction échoue » était vert avant que le script existe : un script absent sort aussi avec le code 1. Il vérifie maintenant que `docker` a bien été appelé.
- **Preuve locale bloquée plus de dix minutes.** Maven avait fini en 13,4 s puis 1,2 s ; la copie de tout le système de fichiers de l'image vers l'hôte ne finissait pas. La commande a été arrêtée, et seul le WAR est maintenant extrait, par un stage `FROM scratch`.
- **Sonde des valeurs « non évaluable ».** Lancée sur les fichiers du dépôt Maven, elle a rendu `the measure value sel cannot be read` : le sel de développement manque dans ce worktree. Relancée avec le sel, elle a examiné 1 636 fichiers sans rien trouver, et elle a trouvé une valeur plantée exprès.
- **Dépôt vide sauvé sous une clé définitive** (revue de spec). L'extraction crée le dossier avant de construire, et son échec ne fait pas échouer le job. La sauvegarde aurait donc pu garder un dossier vide, et la construction témoin serait restée rouge. La sauvegarde exige maintenant une extraction réussie, avec un test rouge d'abord.
- **Construction témoin qui pouvait ne rien examiner** (revues des normes et de spec). Sur un builder déjà utilisé, Docker aurait repris les couches sans lancer Maven. Un commentaire unique à la fin du `pom.xml` du contexte force Maven à tourner, avec un test rouge d'abord.
- **Trois écarts plus petits** (revue des normes) : l'en-tête du workflow était périmé, rien ne vérifiait que les deux listes de chemins sont égales, et la construction témoin n'avait pas de délai. Les trois sont corrigés.

## Leçons

- Un témoin d'échec doit montrer pourquoi il échoue : un code de sortie 1 seul ne distingue pas « la construction a échoué » de « le script n'existe pas ».
- Avec un cache dont les clés ne se réécrivent pas, la sauvegarde dépend du succès de ce qui la précède, jamais du seul « cache absent ».
- Avant de réutiliser un cache voisin, relire la revue de conception d'origine : le raccourci évident était déjà écarté.
- Pour comparer deux constructions, extraire le seul fichier utile, pas l'image entière.

## Vérifier soi-même

Ne pas lancer `agent-run --build-provided-stack` sur la machine de campagne : les identifiants des images figées changeraient. Les commandes ci-dessous passent par un builder jetable et ne produisent aucune image.

```sh
docker buildx create --name mb-332 --driver docker-container
export BUILDX_BUILDER=mb-332
node scripts/provided-stack-offline-build.ts
scripts/maven-cache.sh import <dossier> provided-stack
node scripts/provided-stack-offline-build.ts
docker buildx rm mb-332
```

Observé à `721f335e`, arbre propre :

- sans dépôt : code 1, `No plugin found for prefix 'dependency'` ;
- après le versement d'un dépôt de 67 Mo extrait par `export` : code 0, deux fois de suite, Maven lancé à chaque fois (2,0 s et 2,2 s, puis 2,1 s et 2,7 s) ;
- les identifiants de `provided-application` et `provided-archivage` n'ont pas changé sur la machine.

Observé à `570052ee`, arbre propre : le WAR construit avec Maven Central et celui construit hors réseau contiennent les mêmes 46 fichiers, sha256 égaux.

```sh
npx vitest run --project pure
```

Observé à `721f335e`, arbre propre : `Tests  3838 passed (3838)`.

## Pour aller plus loin

- #316 (PR de G2) : si aucune exécution n'a lu le cache de `main` depuis 7 jours, il a été supprimé. Lancer d'abord le workflow à la main sur `main`.
- Limite : la construction témoin couvre le stage Maven, la seule partie qui dépend de Maven Central. Les images de base viennent toujours de Docker Hub.
- Limite : `tests.yml` et les autres workflows de #149 gardent l'ancienne condition de sauvegarde. Sans construction témoin, un dépôt vide n'y ferait que revenir à Maven Central.
