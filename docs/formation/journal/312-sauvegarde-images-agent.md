# #312 · Étape 7 · S3. agent-run cadré : kit de cadrage et contrôle des conditions

## Objectif

Le ticket #312 traite aussi le kit de cadrage et le contrôle des conditions. Cette fiche ne couvre que sa première partie : la sauvegarde des deux images d'agent de décembre. La spec 07 (« Le contrôle des conditions ») veut que les runs cadrés tournent dans l'image exacte des dix runs sans cadrage. Or reconstruire une image ne redonne pas forcément le même contenu : versions de paquets et couches de base bougent. Les deux images sont donc exportées hors de Docker, et leurs empreintes sont versionnées, avant tout autre travail. Le reste de #312 viendra dans une autre PR, avec sa propre fiche.

## Notions à connaître

- **`docker save`** : écrit une ou plusieurs images dans une archive tar, avec toutes leurs couches et leurs étiquettes. Sans `--platform`, il garde toutes les variantes présentes dans le stockage local. Source : documentation officielle, https://docs.docker.com/reference/cli/docker/image/save/
- **Stockage d'images containerd** : Docker Desktop 4.55 l'utilise ici (`docker info` répond `io.containerd.snapshotter.v1`). Il garde les index d'images (multi-plateformes). L'identifiant affiché par `docker image inspect` est l'empreinte de l'index OCI (`Descriptor.mediaType` vaut `application/vnd.oci.image.index.v1+json`). Source : https://docs.docker.com/desktop/features/containerd/ ; le lien entre identifiant et index vient de l'inspection locale du 14/12.
- **Disposition d'image OCI et `index.json`** : l'archive de `docker save` suit cette disposition. Son `index.json` est le point d'entrée qui cite l'index de l'image par son empreinte. On peut ainsi vérifier une archive sans la recharger dans Docker. Source : spécification OCI, https://github.com/opencontainers/image-spec/blob/main/image-layout.md
- **Modificateurs de paramètres zsh** : en zsh, un `:` suivi d'une lettre après un nom de variable est un modificateur, même sans accolades. `"$1:latest"` applique `:l` (minuscules) puis ajoute `atest`. Source : manuel de zsh, https://zsh.sourceforge.io/Doc/Release/Expansion.html#Modifiers
- **Condition « image de l'agent »** : même identifiant et même empreinte de Dockerfile que dans les `provenance/agent-run.json` des dix runs (spec 07, tableau des conditions ; ADR 0016).

## Ce qui a été construit

- `results/agent-images/2026-12.json` : le relevé de la sauvegarde. Pour chaque image :
  - l'outil et sa version ;
  - le nom, l'identifiant, le label `org.migrabench.dockerfile`, la plateforme et la date de création ;
  - l'archive : nom, sha256 et taille en octets.
  
  S'y ajoutent l'heure de l'export, les versions de Docker Desktop et du moteur, la commande et l'emplacement (hors dépôt).
- `runner/agent-run/saved-images.ts` : `DECEMBER_SAVED_IMAGES_FILE` et `savedImageProblems(record, runs)`. La fonction compare le relevé aux images citées par les runs et rend un problème par écart. Une liste de runs vide est refusée.
- `tests/runner/agent-run/saved-agent-images.test.ts` : le test lit les dix `provenance/agent-run.json` (format `agent-run/1` vérifié) et exige qu'ils concordent avec le relevé. Des témoins changent le nom de l'image, son identifiant, l'empreinte du Dockerfile ou la version de l'outil, retirent une image ou en ajoutent une que personne n'a utilisée. Chacun attend le nombre exact de problèmes.

## Les choix faits et pourquoi

- **Karim lance lui-même les commandes de sauvegarde** (sa demande) : l'agent n'a fait que lire Docker (`docker image inspect`, `docker image ls`). Cela exclut toute suppression, reconstruction ou mise à jour d'image.
- **`docker save` sans `--platform`** : chaque index ne contient que `linux/arm64`. Filtrer par plateforme risquait de réécrire l'index, et un `docker load` ne redonnerait plus le même identifiant. Option écartée : `--platform linux/arm64`.
- **Contrôle de l'archive par son `index.json`, pas par `docker load`** : recharger aurait touché au stockage de Docker. Lire `index.json` avec `tar -xOf` suffit à voir l'identifiant de l'image dans l'archive.
- **Contrôle avant et après l'export** : un `check` compare l'identifiant et le label aux valeurs des runs, avant puis après `docker save`. Il prouve que l'étiquette `latest` n'a pas bougé pendant l'export.
- **Relevé généré, pas tapé** : un script lit `SHA256SUMS`, `saved-at.txt`, `docker-version.txt`, les `*.inspect.json` du dossier de sauvegarde et la version de l'outil dans la provenance du run 01. Il écrit le JSON. Le test vérifie ensuite la concordance avec les dix runs.
- **Emplacement sans chemin absolu** : `~/migrabench-images/2026-12/`. Le chemin du dossier personnel ne va pas dans le dépôt, comme `agent-run` remplace `<HOME>` dans ses sorties.
- **Image de la passerelle sauvegardée par Karim, non versionnée** : la spec ne demande que les deux images d'agent, et l'empreinte de la passerelle n'est pas dans les relevés de décembre (limite écrite de la spec 07).
- **Décidé seul : le module sous `runner/agent-run/`**, pour que le contrôle des conditions de S3 puisse le réutiliser. Option écartée : la logique dans le seul fichier de test.
- **Décidé seul : une fiche nommée d'après la partie livrée**. Cette PR ne ferme pas #312. Le nom `312-sauvegarde-images-agent.md` laisse à la PR qui fermera le ticket sa propre fiche, sur le kit et le contrôle des conditions.

## Difficultés rencontrées

- **La fonction `check` donnée à Karim échouait sous zsh** (signalée par Karim).
  - *Symptôme* : sous zsh, `docker image inspect "$1:latest"` ne trouvait pas l'image.
  - *Cause* : zsh lit `:l` comme le modificateur « minuscules ». `"$1:latest"` devient `migrabench-agent-claude-codeatest`. Reproduit avec `zsh -c 'x=Abc; echo "$x:latest"'`, qui affiche `abcatest`, quand bash affiche `Abc:latest`. La boucle `"$i:latest"` des `*.inspect.json` avait le même défaut.
  - *Résolution* : Karim a écrit `"${1}:latest"` et `"${i}:latest"`. Ses deux `check` ont alors donné OK avant et après l'export.
- **Revue séparée « normes »** : le test était rangé sous `tests/runner/`, alors que les tests de `runner/agent-run/` vivent sous `tests/runner/agent-run/`. Il y est déplacé.
- **Revues « normes » et « spec »** : le témoin « image absente » n'attendait qu'au moins un problème. Il aurait passé avec un problème d'une autre nature. Il attend désormais cinq problèmes qui nomment tous `claude-code`.
- **Revue « normes »** : le champ « nom de l'image » était comparé sans témoin. Un témoin a été ajouté.
- **Revue « normes »** : le test lisait les provenances sans vérifier leur format. Un champ renommé aurait donné `undefined` des deux côtés, sans erreur. Le test vérifie maintenant `format === AGENT_RUN_FORMAT`, comme `tests/score/agent-records.ts`.
- **Revue « normes »** : la constante `SAVED_IMAGES_FILE` avait un nom générique pour un fichier daté. Elle s'appelle désormais `DECEMBER_SAVED_IMAGES_FILE`. La comparaison des champs, d'abord un tuple de chaînes non typé, est devenue une liste d'objets nommés.
- **Revue « normes »** : une leçon affirmait que les scripts de l'étape 7 suivaient déjà la règle des accolades, alors qu'aucun événement ne le montre. Elle dit maintenant ce qu'on fera. Les preuves hors dépôt décrivent l'état du dossier de sauvegarde.
- **Test rouge d'abord** : le premier lancement de `tests/runner/saved-agent-images.test.ts` échouait à l'import, car `runner/agent-run/saved-images.ts` n'existait pas encore. Il est vert après l'écriture du module et du relevé.

## Leçons

- **Dans un script shell qu'on donne à lancer, entourer d'accolades toute variable suivie de `:`** (`"${var}:latest"`). Le shell de Karim est zsh, et bash ne montre pas le piège. Les scripts et commandes de l'étape 7 appliqueront cette règle. C'est l'échec de `check` sous zsh qui le montre.
- **Un témoin attend un compte exact et le texte du problème**, jamais « au moins un ». Sinon, il passe pour une autre raison que celle qu'il teste. Les deux revues l'ont relevé sur le témoin « image absente ».
- **Avec le stockage containerd, l'identifiant d'une image est l'empreinte de son index**. Une archive `docker save` complète se vérifie donc sans Docker, en lisant son `index.json`. Le contrôle de cette session l'a montré pour les deux archives.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/runner/agent-run/saved-agent-images.test.ts
```

Observé pendant la session, sur la branche `chore/312-save-agent-images` : `c8a226d`, plus les corrections de revue (test déplacé, témoins, format, constante) avant leur commit. Résultat : `Tests  10 passed (10)`. Avant les corrections, sur `c8a226d` et un arbre propre : `Tests  9 passed (9)`.

Sur la machine qui garde la sauvegarde :

```sh
cd ~/migrabench-images/2026-12 && shasum -a 256 -c SHA256SUMS
```

Observé le 14/12 : dossier de sauvegarde tel que Karim l'a laissé, archives en lecture seule (`-r--------`), `saved-at.txt` à `2026-12-14T14:17:27Z`.

```text
migrabench-agent-antigravity-cli.tar: OK
migrabench-agent-claude-code.tar: OK
migrabench-gateway.tar: OK
```

```sh
tar -xOf migrabench-agent-claude-code.tar index.json
```

Observé le 14/12, même état (abrégé) : `"digest":"sha256:408a992a2c86e95b0f39f154910439ee08aec59afc118e856c66b4d0bef4f327"` et `"io.containerd.image.name":"docker.io/library/migrabench-agent-claude-code:latest"`.

```sh
zsh -c 'x=Abc; echo "$x:latest"; echo "${x}:latest"'
```

Observé : `abcatest`, puis `Abc:latest`.

## Pour aller plus loin

- Le reste de #312 : le kit de cadrage dans `/work` et le contrôle des conditions avant chaque lancement cadré. La revue de conception de ce ticket de verdict a lieu avant le code.
- ADR 0016 : la condition « mêmes conditions que les dix runs » et la voie B, refaire les runs sans cadrage, si un écart apparaît.
- Limite : une seule copie des archives, sur le Mac de Karim. Une deuxième copie, sur un disque externe ou un stockage distant, réduirait le risque de perte.
- Limite : la CI vérifie le relevé contre les dix runs, pas contre `SHA256SUMS`, qui est hors dépôt. Le sha256 des archives ne se recontrôle que sur la machine de la sauvegarde.
- Limite : l'image de la passerelle n'a pas d'empreinte dans les relevés de décembre (spec 07, « Limites écrites »).
