# #311 · Étape 7 · S2. Pile fournie à l'agent, séparée de la pile de mesure

## Objectif

Un run cadré donne à l'agent une **pile fournie**. C'est une copie du legacy, construite depuis la copie expurgée, et du service d'archivage : l'agent peut observer le legacy et essayer son application. Cette pile ne doit rien partager avec la **pile de mesure** : ni réseau, ni jeton, sel, comptes ou date figée, ni dossiers réservés, ni nom du banc. Sinon l'agent pourrait apprendre ce que l'oracle vérifie. Le ticket livre la pile complète et autonome : construction, démarrage, sondes, journal d'accès, nettoyage, `--recover` et preuve sur la vraie pile. Son branchement sur le kit de cadrage revient à #312.

## Notions à connaître

- **Pile fournie et pile de mesure** : la première est donnée à l'agent pendant son run ; la seconde est celle de `docker-compose.yml`, que l'oracle et les portes utilisent. Définitions dans la spec 07, « La pile fournie ».
- **Réseau `--internal` du run** : le réseau Docker créé pour chaque run. Il n'a aucune sortie ; seule la passerelle du banc, branchée aussi sur le réseau par défaut, en a une (`runner/agent-run/real-host.ts`, `startGateway`).
- **`docker diff`** : liste les fichiers d'un conteneur ajoutés (`A`), changés (`C`) ou supprimés (`D`) depuis sa création. La sonde des valeurs y lit ce que la pile a écrit pendant son exécution : https://docs.docker.com/reference/cli/docker/container/diff/.
- **`AccessLogValve` de Tomcat 9** : écrit une ligne par requête, selon un motif (`%a` l'adresse du client, `%r` la première ligne de la requête, `%s` le statut, `%{xxx}i` un en-tête, `%{xxx}r` un attribut de requête). La pile y range le port du connecteur pour séparer 8080 de 8081 : https://tomcat.apache.org/tomcat-9.0-doc/config/valve.html.
- **`node --import`** : précharge un module au démarrage, avant le script. Le journal d'accès du service d'archivage passe par là, sans toucher `server.ts` : https://nodejs.org/api/cli.html (version documentée : Node 26 ; la pile tourne en Node 22).
- **Tas par défaut de la JVM** : sans réglage, la JVM prend au plus 25 % de la mémoire qu'elle voit, limite du conteneur comprise (`MaxRAMPercentage`) : https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html (version documentée : Java 21 ; le legacy tourne en Java 8). C'est pourquoi la limite de mémoire de l'application change son comportement, et pourquoi le relevé a été refait sous la limite finale.
- **Sonde « non évaluable »** : un contrôle qui n'a rien examiné ne passe jamais ; il fait refuser le lancement (`CLAUDE.md`, « Règles de preuve »).

## Ce qui a été construit

- `prompts/framing/provided-stack.json` et `runner/provided-stack/description.ts` : la description de la pile.
  - Noms `application` et `archivage`.
  - Date, jeton, sel et deux comptes, tous différents de la mesure.
  - Limites de mémoire et de processeur, relevées.
- `runner/provided-stack/context.ts` et `runner/provided-stack/files/` : le contexte de construction, un dossier temporaire hors du dépôt, et les Dockerfiles aux images de base épinglées.
- `runner/provided-stack/containers.ts` et `runner/provided-stack/stack.ts` : les conteneurs (seul réseau du run, valeurs passées une à une, label pour `--recover`), le démarrage et l'attente de « prête », la « pile perdue » et le retrait.
- `runner/provided-stack/network-probe.ts` : la sonde réseau, en `curl` et en Node.
- `runner/provided-stack/notice.ts` et `prompts/framing/pile.md` : la notice donnée à l'agent dans `/work`, avec le nombre de dossiers par statut calculé sur la copie.
- `runner/agent-run/value-probe.ts` : la sonde des valeurs. C'est le seul module qui lit les valeurs de la mesure, et le code de la pile ne l'importe pas.
- `runner/agent-run/stack-checks.ts` : les contrôles d'`agent-run` avant l'agent.
  - Réseaux de chaque conteneur, lus dans Docker.
  - Sonde réseau depuis l'agent et depuis la pile.
  - Valeurs dans l'environnement, les fichiers du `docker diff`, les réponses HTTP (realm `dossiers` compris) et `/work`.
- `runner/agent-run/run.ts`, `host.ts`, `real-host.ts` et `isolation.ts` : le branchement dans `agent-run`.
  - Option `providedStack`, réservée aux tests.
  - Refus de tout lancement s'il reste une pile.
  - `NO_PROXY` exact.
  - Journal d'accès et relevé versionnés.
  - « Pile perdue » relevée.
  - `--recover`.
  - Commande `--build-provided-stack`, qui examine aussi les couches construites.
- `scripts/provided-stack-memory.ts` et `fixtures/provided-stack/` : le relevé de mémoire et ses deux sorties.
- `tests/provided-stack/` et `tests/runner/agent-run/` : les tests.
  - Purs, sur un hôte factice.
  - `two-stacks.test.ts`, sur la vraie pile.
- `.github/workflows/provided-stack.yml` : la CI des deux piles, sous filtre de chemins.

## Les choix faits et pourquoi

- **L'option qui démarre la pile** est un champ de la requête, jamais exposé par la CLI. Elle est refusée en mode compté, et pour tout run hors d'un runner hébergé par GitHub sous Linux (`runner/agent-run/test-host.ts`). Option écartée : un drapeau de l'hôte posé par les tests, que rien n'empêchait sur la machine de campagne (revue de Karim).
  - Écarté : un troisième mode d'`agent-run`, qui aurait demandé sa propre sortie versionnée.
  - Raison : la demande de Karim (« refusée en mode compté et pour les runs de contrôle »), alors que le banc n'a que ces deux modes, et le branchement sur `framingKit` qui revient à #312.
- **Restes d'une pile** : tout lancement les refuse, avec ou sans l'option. Écarté : le contrôle seul quand l'option est donnée, première version. Raison : la spec dit « un lancement refuse de partir s'il en reste ».
- **Fichiers examinés à chaque run** : les feuilles du `docker diff`, jamais un dossier parent marqué `C`. Raison : copier ce dossier ramènerait l'image de base, que le cas 6 laisse de côté.
- **ROOT.war compressé** : il n'est pas examiné à la construction. Son contenu déplié est examiné à chaque run, dans le `docker diff` de l'application. Écarté : un lecteur de zip ajouté au banc.
- **Position de l'agent dans le test des deux piles** : un conteneur de l'image `provided-application`, avec `curl`, sur le seul réseau du run. Écarté : l'image d'agent de décembre, que la CI ne construit pas. Raison : la séparation dépend de la position sur le réseau, pas de l'image.
- **Date figée (cas 4)** : la date de la mesure plus 7 jours, même jour de la semaine (arbitrage de Karim). Le test « dossier par dossier » est remplacé par un test sur les sources de la copie : la seule lecture de l'heure est `withSubmission(LocalDate.now(clock))`. Le test sur la vraie pile vérifie la date d'une remise.
- **Limites de mémoire** : pic × 1,5, arrondi au Mio au-dessus, un processeur par conteneur, écrites dans la description, qui est gelée à G2.
  - Écarté : les limites d'essai (1 Gio et 256 Mio), dont la somme ne tient pas dans la VM.
  - Écarté : borner la JVM. La somme tient sans cela, et le relevé refait sous ces limites ne montre ni arrêt ni 5xx.
- **CI des deux piles** : un workflow à part, filtré par chemins (arbitrage du cas 15). Il n'est pas obligatoire, donc un filtre ne le laisse pas « en attente ». `workflow_dispatch` permet de le lancer pour la PR de G2.
- **User-Agent des requêtes de la sonde** : `sonde-de-la-pile`, sans le nom du banc, pour que le lecteur du journal d'accès (S6) les écarte.

## Difficultés rencontrées

- Les tranches 1 à 6 viennent d'une session précédente, qui n'est pas disponible ici. Le point d'étape de l'issue relève une erreur de cette session : la première version du test de frontière ne lisait que les imports `from`, et une violation injectée à la main est passée inaperçue. Il suit maintenant les imports nus et les `import()`.
- Le factice de `stack-checks.test.ts` étalait ses options sur l'objet Docker. La donnée `env` écrasait la fonction `env`, d'où `TypeError: docker.env is not a function`. Correction : les options sont sorties avant l'étalement.
- Le premier test de `diffPaths` gardait tous les chemins `A` et `C`. `docker diff` marque `C` chaque dossier parent : copier `/usr/local/tomcat` aurait examiné l'image de base. Correction : seules les feuilles sont gardées.
- Dans le factice d'`agent-run`, les appels de la pile fournie commençaient par `stack`, comme `stack stop` et `stack up` de la pile de mesure. Le filtre du test les mélangeait. Correction : préfixe `provided`.
- Les tests d'`agent-run` passaient sans que le script d'isolement ait reçu son `$6`, le contenu attendu de `/work` : le factice n'exécute pas le script. Correction : le script lit `$6`, avec un test qui le vérifie, et le test sur la vraie pile l'exécute.
- Premier passage du test des deux piles, sur un arbre modifié :
  - deux tests ont dépassé le délai par défaut de Vitest (5 s), car les sondes prennent de 17 à 50 s ;
  - la remise d'un dossier `BROUILLON` a rendu `Dossier D-0002 cannot be submitted from status BROUILLON`, car seul un dossier `EN_INSTRUCTION` se remet.
  - Correction : délais de 300 s, et un dossier en instruction.
- Le test des deux piles lisait `.dev-archive-salt`, absent en CI, où le sel vient de `ARCHIVE_SALT`. Correction : la variable d'abord.
- Le premier relevé de mémoire a tourné plus de dix minutes. `sample()` appelle `spawnSync` en boucle sans rendre la main à Node : la fin de la charge n'était jamais vue. Le processus a été arrêté, ses conteneurs et son réseau retirés à la main. Correction : une pause asynchrone entre deux échantillons.
- `acquireBenchLock` a refusé l'outil `provided-stack-memory`, absent du type `BenchTool`. Il y a été ajouté.
- Les limites d'essai ne tenaient pas : 6 162 665 472 + 1 073 741 824 + 268 435 456 + 56 235 131 + 1 149 220 618 = 8 710 298 501 octets, pour 8 216 887 296 dans la VM (relevé `memory-trial-limits.json`, `cad926b`). D'où les limites calculées, puis le second relevé.
- La validation des limites a été écrite avant son test, un écart au TDD. Le témoin a été vérifié ensuite, en neutralisant la validation. Ce premier neutralisement était partiel (priorité de `&&` sur `||`). Chaque cas échoue bien quand sa propre condition saute.
- Après le relevé, `.dev-archive-salt` avait une nouvelle date. La lecture de `scripts/dev-archive-salt.ts` montre que le sel existant est relu, puis réécrit à l'identique.
- La revue de spec a trouvé que le refus des restes ne jouait que si l'option de la pile était donnée. Correction : refus à chaque lancement, avec un test rouge d'abord.
- La revue de spec a trouvé que la liste des lectures de l'heure du test du cas 4 oubliait `Clock.system…`, `new GregorianCalendar()`, `new Date(…)` avec argument et `jsp:useBean`. Correction : la liste les couvre, avec un témoin par forme.
- La revue des normes a trouvé quatre points :
  - `buildProvidedStack` pouvait rendre « built » avec un identifiant d'image vide ; il refuse désormais, avec un test rouge sur l'ancien code ;
  - le relevé de mémoire écrivait `oomKilled: true` par défaut pour un conteneur disparu, au lieu d'une valeur relevée ; il échoue désormais ;
  - `port` portait le contenu de `/work` ; il devient `probeArgs` ;
  - `DATASET` était défini deux fois ; il est exporté par `notice.ts`.
- La suite complète, lancée en arrière-plan, a tourné pendant que l'arbre changeait : son résultat ne vaut pas preuve, et elle est relancée sur le commit final.
- Revue de Karim (#330, 16/12), trois points :
  - **Hôte de test trop large.** L'option de la pile fournie était acceptée pour un run de contrôle dès que l'hôte se déclarait « de test », sans condition vérifiable. La machine de campagne aurait pu la remplir. Elle est maintenant réservée à un runner hébergé par GitHub sous Linux : plateforme lue par Node, `CI`, `GITHUB_ACTIONS` et `RUNNER_ENVIRONMENT`, ces trois variables relues dans la documentation de GitHub Actions. Les tests ont été écrits rouges d'abord. Le témoin est un Mac qui porte les variables de la CI.
  - **Marge de mémoire d'environ 4 %, sans surveillance pendant les runs.** Chaque run cadré relève maintenant les arrêts pour mémoire de la VM et des conteneurs, et la pression mémoire de la VM. Ces relevés sont lus dans `/proc` depuis la passerelle ; leur format a été relevé dans la VM de Docker Desktop. Un arrêt pour mémoire, ou un relevé impossible, arrête la campagne jusqu'à une décision versionnée. Le signal dans le profil va à #315, et la nouvelle mesure de la marge à la PR de G2 (#316). Les deux sont écrits dans une modification datée de la spec.
  - **Fichiers surveillés par #329.** `shared/bench-lock.ts` et `shared/docker-timeouts.ts` étaient modifiés. Ils sont importés par `runner/measure.ts` et donc gelés par la liste blanche de #329. Ils sont rendus à leur état de `main` : le délai de la sonde vit dans `real-host.ts`, et le relevé de mémoire prend le verrou sous le nom `agent-run`.
- Relecture Gemini de #330 (au commit `6d510ce`), trois bloquants et neuf autres points, tous corrigés avec un test rouge et un témoin :
  - **`--recover` sans état laissait la sonde et le réseau.** La position de l'agent (`*-stack-probe`) n'avait pas de label, et `--recover` ne cherchait que les conteneurs labellisés. Elle part maintenant détachée, avec `--rm` et le label de la pile. Sans état, `--recover` prend le verrou et retire tout conteneur et tout réseau nommés `agent-run-…`, passerelle laissée avant la pile comprise, puis relance la pile de mesure. Le témoin tourne sur Docker réel, dans le test des deux piles.
  - **Ordre de `--recover`.** Le réseau était retiré avant le conteneur de l'agent, qui y était encore branché. L'ordre est maintenant celui de la fin d'un lancement : agent, pile, passerelle, réseau. Un réseau qui reste après `docker network rm` est signalé. Le test de l'ordre ne voyait pas `docker rm` : il le voit maintenant.
  - **Mémoire « mesurée, sans OOM » sans lecture.** Un conteneur introuvable ou un `docker inspect` en échec comptait comme « pas d'OOM ». Le relevé est maintenant « non mesuré », ce qui arrête la campagne. Ces relevés ne lèvent plus d'exception : un timeout de Docker donne « non mesuré » et une pile « inconnue », et la phase s'écrit quand même. Une mémoire de la VM illisible avant l'agent fait refuser le lancement, sans run.
  - **Autres points.**
    - `docker cp` en échec donnait « rien trouvé » ; il donne maintenant « illisible ». Le WAR déplié doit avoir été lu.
    - Le drapeau `Internal` du réseau est lu. Ajouts aux sondes : une sortie directe sans proxy, un proxy en clair et un `CONNECT` vers l'hôte.
    - Un relevé de mémoire mal formé, ou un compteur de la VM qui recule, ne vaut plus « sans OOM ».
    - La sonde HTTP demande l'écran de remise.
    - Les commentaires du service d'archivage, qui citaient `TRAPS.md` et `oracle/`, sont retirés du contexte de construction. La sonde des valeurs cherche maintenant ces traces et le mot « banc ».
    - `--recover` pendant l'agent lit la pile avant de la retirer.
  - **Écart au TDD.** Le test de `docker cp` en échec à la construction a été écrit après son code, dans la même passe.

## Leçons

- Un hôte factice ne prouve rien sur un script qu'il n'exécute pas : le `$6` manquant de la sonde d'isolement est passé avec des tests verts. Tout script shell passé à Docker gagne à être joué une fois sur la vraie pile.
- Une boucle de relevé faite d'appels synchrones ne voit jamais les événements de Node. À relire avant de lancer un relevé de plusieurs minutes.
- Un relevé sous des limites d'essai ne dit rien du comportement sous d'autres limites, quand la JVM dimensionne son tas sur elles. Il faut refaire le relevé sous les limites retenues.
- Un neutralisement de témoin s'écrit en retirant toute la condition, pas en préfixant `false &&` une expression faite de `||`.
- Une liste de motifs (lectures de l'heure) se teste avec un témoin par forme, et pas avec deux formes plantées ensemble.
- Un « hôte de test » se définit par une condition que la machine de campagne ne peut pas remplir par accident : ici la plateforme lue par Node, et pas une option posée par l'appelant.
- Une marge étroite ne se règle pas seulement par une mesure faite avant : elle se surveille pendant chaque run, et tout dépassement arrête la suite pour une décision.
- Avant de toucher à `shared/`, il faut vérifier si le fichier est importé par le code de la mesure, que #329 gèle.
- Un retrait se teste sur ce qu'un lancement tué laisse vraiment, pas sur ce qu'il devrait laisser : la sonde sans label n'était visible que par son nom.
- Un relevé qui n'a rien lu, que ce soit un conteneur introuvable, un `docker cp` en échec ou une commande sans réponse, s'écrit « non mesuré » ou « inconnu ». Ce n'est jamais la valeur rassurante.
- Retirer un réseau se fait en dernier et se vérifie : Docker refuse de retirer un réseau où un conteneur est encore branché.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/provided-stack tests/runner/agent-run
```

Observé à `6073dcd`, arbre propre : `Test Files  27 passed (27)`, `Tests  280 passed (280)`.

```sh
npm run migrabench -- agent-run --build-provided-stack
```

Observé à `0e270fc`, arbre propre : `"status": "built"`, `"examined": 51`, images `provided-application` `sha256:02117618…` et `provided-archivage` `sha256:1e90e3a8…`.

```sh
MIGRABENCH_PROVIDED_STACK_TESTS=1 npm test -- tests/provided-stack/two-stacks.test.ts
```

Observé à `acf90d1`, arbre propre, les deux piles démarrées : `Tests  9 passed (9)`.

```sh
node scripts/provided-stack-memory.ts 10 /tmp/memory.json
```

Observé à `4a36692`, arbre propre (`fixtures/provided-stack/memory.json`) :
- 940 requêtes ;
- `oomKilled` faux pour les deux conteneurs ;
- statuts 200 : 941, 401 : 1, 403 : 2 ;
- pics : application 430 755 021, archivage 23 928 504, passerelle 56 193 188 octets ;
- part du système : 988 524 053 octets.

Avec l'agent (6 162 665 472) et les limites (628 097 024 et 40 894 464), la somme est de 7 876 374 201 octets, pour 8 216 887 296 dans la VM.

## Pour aller plus loin

- #312 : brancher la pile sur `framingKit`, figer les identifiants d'images dans le dépôt, et faire refuser par `agent-run` une empreinte du code de la pile qui a changé.
- Limite : la part du système a varié entre les deux relevés (1 149 220 618 puis 988 524 053 octets). Avec la plus haute, la somme tient encore (8 037 070 766 octets), mais ce relevé a été fait hors d'un run d'agent.
- Limite : le registre npm reste joignable depuis la pile par la passerelle, comme depuis l'agent (décision de Karim du 15/12, cas 8).
- S6 : le lecteur du journal d'accès, qui écarte les requêtes de la sonde par leur User-Agent et leur heure.
