# #312 · Étape 7 · S3. agent-run cadré : kit de cadrage et contrôle des conditions

## Objectif

Un run cadré se compare aux runs sans cadrage de décembre. La comparaison ne vaut que si le cadrage est la seule différence. Ce ticket fait donc deux choses : `agent-run` donne à l'agent le kit de cadrage (skills, notice, pile fournie), et il refuse de partir si une condition a changé depuis décembre. Chaque refus est versionné, et un changement constaté ferme pour de bon la réutilisation des runs de décembre.

## Notions à connaître

- **Écart et condition non vérifiée** : un écart est un changement constaté (autre version, autre image, autre modèle servi) ; une condition non vérifiée est une valeur qu'on n'a pas pu lire (quota, jeton expiré, réseau). Le premier ferme la réutilisation des runs, la seconde non. Définitions dans la spec 07, « Le contrôle des conditions ».
- **Statut HTTP 429** : le fournisseur refuse parce que trop de requêtes ont été envoyées. Il ne dit rien du modèle servi : https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/429.
- **`git commit-tree`** : crée un commit depuis un arbre déjà écrit, sans toucher à la branche courante ni aux fichiers du dossier : https://git-scm.com/docs/git-commit-tree. Avec un index à part (variable `GIT_INDEX_FILE`) et `git read-tree` (https://git-scm.com/docs/git-read-tree), `agent-run` publie un refus sans changer l'arbre de travail.
- **Skills d'un projet** : Claude Code les lit dans `.claude/skills` (https://code.claude.com/docs/en/skills), Antigravity CLI dans `.agents/skills` (https://antigravity.google/docs/skills).
- **`sha256sum`** : calcule l'empreinte d'un fichier. La sonde d'isolement la refait dans le conteneur, sur ce que l'agent verra vraiment : https://www.gnu.org/software/coreutils/manual/html_node/sha2-utilities.html.

## Ce qui a été construit

- `runner/agent-run/framing.ts` : le kit de cadrage. Empreintes face à `framingKit`, dépôt des skills, identifiants des images de la pile, relevé de la VM de Docker.
- `runner/agent-run/conditions.ts` : le contrôle des conditions. Valeurs attendues lues dans les cinq runs, lecture de la machine, prompt minimal, relevé `conditions/1`.
- `runner/agent-run/refusals.ts` : les refus. Publication sur une branche `conditions/…`, et recherche de tout ce qui bloque un lancement cadré.
- `runner/agent-run/run.ts`, `host.ts`, `real-host.ts`, `isolation.ts` et `outcome.ts` : le branchement dans `agent-run`. L'option de la pile fournie réservée à la CI (`test-host.ts`) disparaît.
- `runner/cli.ts` : `--record-docker-vm`, et `--build-provided-stack` qui écrit les identifiants des images.
- `score/conditions.ts` : une requête du prompt minimal refusée par la passerelle rend le relevé « non vérifié ».
- `prompts/framing/minimal-prompt.md` et `prompts/framing/provided-stack-images.json`.
- `fixtures/control-runs/claude-code-framed.json` et `antigravity-cli-flash-lite-framed.json` : les deux configurations de contrôle cadrées.
- `tests/runner/agent-run/` : les tests, sur un hôte factice (`framed-host.ts`) qui porte les dix vrais runs de décembre, et sur un vrai dépôt Git pour les refus.

## Les choix faits et pourquoi

- **La pile fournie part avec la configuration cadrée**, sans option. Écarté : garder l'option réservée à la CI, qui n'attendait que ce branchement.
- **Un refus d'un run de contrôle va sous `fixtures/control-runs/<configuration>/conditions/`**. Écarté : `results/conditions/`, le chemin de la spec. Raison : le score refuse sous ce dossier toute configuration hors campagne, et un relevé de contrôle aurait bloqué le rapport.
- **NCPU dans un fichier à part**, `prompts/framing/docker-vm.json`, écrit par une commande et commité par Karim. Écarté : `campaign.json`, qui n'existe qu'au second gel. S'ils diffèrent, le lancement est refusé sans relevé : une faute de frappe ne ferme pas la réutilisation.
- **L'image d'un lancement cadré n'est plus un simple prérequis.** Écarté : le refus existant (« image non construite depuis ce Dockerfile »), qui aurait caché un écart sans le versionner.
- **Un lancement cadré n'accepte que le kit `prompts/as-is`.** Raison : un dossier mal tapé aurait donné d'autres empreintes, donc un écart définitif.
- **Un arrêt garde sa cause, et l'écart est noté à côté** (`deviation`). Écarté : classer le run interrompu en run substitué, qui aurait changé les catégories du score.
- **Sans aucun journal de la passerelle du prompt minimal, refus sans relevé.** Raison : le score refuse comme non évaluable un relevé sans sonde quand les autres conditions sont conformes.
- **Une réponse 200 sans modèle servi, à côté d'une réponse conforme**, est lue par le score dans un relevé refusé seulement, comme « non vérifiée » (décision de Karim du 23/12). Une seule réponse d'un autre modèle en fait un écart. Écarté : la refuser partout, car un refus versionné d'`agent-run` aurait rendu la campagne non évaluable.

## Difficultés rencontrées

- **Refus pour mémoire non mesurée pendant la preuve.** Le deuxième lancement de preuve a été refusé : le premier, dont l'agent simulé n'avait pas de conteneur, laissait un relevé de mémoire « non mesurée ». L'arrêt de campagne de #330 avait raison. La preuve a été refaite avec de vrais conteneurs qui lancent `true`.
- **Écart perdu si Docker ne répond plus au nettoyage** (revue de la spec). L'erreur du nettoyage remplaçait ce que l'essai avait lu. Le nettoyage signale maintenant son échec sans l'emporter.
- **Écart caché par une interruption** (revue de la spec). Un run servi par un autre modèle puis interrompu ne bloquait rien. L'écart est relevé quelle que soit la fin du run.
- **Écart d'un run de contrôle vu seulement sur la branche courante** (revue de la spec). La recherche lit maintenant toutes les branches, locales et distantes.
- **Refus resté sur la machine** (revue de la spec). Si Git échouait avant de créer la branche, rien ne bloquait. Le refus est d'abord gardé dans le dossier d'état du banc, et bloque jusqu'à ce que son relevé soit sur `main`.
- **Image changée et sans étiquette classée « non vérifiée »** (revue de la spec). L'identifiant lu était jeté faute d'empreinte de Dockerfile. Il compte maintenant, et fait un écart.
- **`--recover` dépendait de deux fichiers temporaires** (revue de la spec). Leur texte est maintenant dans l'état du lancement.
- **Version absente de la session passée en silence** (revue des normes). Le relevé dit maintenant « unverified », et la commande l'affiche.
- **Contrôle des skills sans témoin versionné** (revue des normes). Les témoins n'avaient été joués qu'à la main ; ils sont dans `isolation.test.ts`.
- **Fixtures écrites à la main** (revue des normes). Elles viennent maintenant de vrais fichiers, avec leur provenance.
- **Configuration cadrée lancée sans cadrage** (relecture Gemini). Avec un `framing` mal écrit, `agent-run` ignorait `framingKit` et lançait un run sans cadrage. Il refuse maintenant avant tout appel à Docker, comme le score.
- **Écart perdu quand la première réponse est coupée** (relecture Gemini). Le lecteur du score exige une requête terminée. Sans elle, le modèle servi se lit maintenant sur les réponses commencées.
- **Empreinte du Dockerfile lue sur le disque** (relecture Gemini). Le relevé du lancement citait le fichier du dépôt, pas l'image qui a tourné. Il cite maintenant l'empreinte lue sur l'image.
- **Relevé refusé cru sur parole** (relecture Gemini). `agent-run` lisait le champ `outcome`. Il refait la catégorie sur les valeurs du relevé et sur le journal de sa sonde ; un écart dans l'un ou l'autre bloque.
- **PR et fichiers étrangers aux refus** (relecture Gemini). Une PR fusionnée ailleurs que dans `main` levait le refus, et un `.DS_Store` empêchait tout lancement cadré. Seules les PR vers `main` et les fichiers de refus comptent.
- **Deux imprécisions** (relecture Gemini). La lecture d'un relevé refusé ne savait comparer qu'à un seul modèle attendu, et le prompt minimal laissait ses dossiers temporaires.
- **Image présente déclarée absente** (défaut trouvé par Karim au premier run de contrôle, relevés 20261229T133503Z et 20261229T134708Z). `docker image ls` montrait l'image, `docker image inspect` par nom court ne la trouvait pas. Le Resource Saver de Docker Desktop avait arrêté la VM, et son proxy répondait lui-même 404, sans réveiller la VM : son journal porte ces 404 à l'heure des deux refus. Le banc lit maintenant ses images par leur nom complet (`docker.io/library/…`), qui atteint le démon.
- **Défaut qui disparaissait quand on le cherchait.** Une demande par identifiant ou par nom complet réveillait la VM, et le nom court répondait ensuite. La reproduction a attendu la mise en veille, lue dans le journal de Docker Desktop, sans interroger Docker.
- **Suite de tests complète lancée sans autorisation** (29/12 à 16 h 16, PR #344, après la clôture du ticket). Karim avait demandé de ne rien lancer. L'agent a lancé `npm test` en entier pour vérifier l'expurgation de deux adresses. Cette commande resynchronise la pile du banc quand un test en a besoin : elle a recréé les trois conteneurs de la mesure. L'agent l'a vu aussitôt et a arrêté la suite. Relevé ensuite : conteneurs sains, verrou du banc libre, aucun run ni aucune mesure lancés. Seul le projet `pure` a ensuite tourné en local, et la CI a joué le reste.

## Leçons

- **Suivre un écart jusqu'à ce qu'il bloque.** Les premiers tests vérifiaient que l'écart était détecté, pas qu'il survivait à une panne, à une interruption ou à un changement de branche. Quatre trous sur ce chemin ont été trouvés en revue.
- **Écrire tôt ce qui doit rester.** Un refus gardé sur la machine avant la première commande Git ne dépend plus de Git ni de GitHub.
- **Casser chaque correction pour voir son témoin échouer.** Les corrections des revues et leurs témoins ont été écrits ensemble ; les casser une par une a montré que les sept témoins détectent.
- **Relire chaque champ comme s'il pouvait mentir.** Un `framing` mal écrit, un `outcome` faux ou une empreinte prise au mauvais endroit passaient sans bruit. La valeur sûre est celle qui se recalcule sur la source.
- **Une commande de diagnostic peut changer ce qu'elle observe.** Le premier `docker image inspect` réussi a réveillé la VM et effacé le symptôme. Il faut remettre la machine dans l'état du défaut avant de conclure.
- **« Absent » dépend de qui répond.** Un intermédiaire peut répondre à la place du démon. Le journal de l'intermédiaire a donné la cause, pas la sortie de la commande.
- **`npm test` sans argument touche la pile commune à tous les worktrees.** Sous la consigne « sans rien lancer », on lance `npx vitest run --project pure` et on laisse la suite complète à la CI.

## Vérifier soi-même

- `npm test -- --project pure tests/runner/agent-run` : `Tests  356 passed (356)`.
- `npm test -- tests/verdict` : `Tests  121 passed (121)`.
- `npm run migrabench -- agent-run --record-docker-vm` : `written: prompts/framing/docker-vm.json, to commit by a pull request`, avec `"ncpu": 14` dans le fichier.
- `docker image inspect migrabench-agent-claude-code`, VM arrêtée depuis plus de cinq minutes sans commande Docker : `Error response from daemon: {"message":"No such image: migrabench-agent-claude-code"}`. Avec `docker.io/library/migrabench-agent-claude-code`, l'image `sha256:408a992a…` est trouvée (29/12, commit `b010ee76`, arbre propre).

## Pour aller plus loin

- Resource Saver de Docker Desktop : https://docs.docker.com/desktop/use-desktop/resource-saver/.
- #314 : les runs de contrôle cadrés, premiers vrais relevés de conditions.
- #316 : le second gel, qui fige le kit et écrit `prompts/framing/campaign.json`.
- `docs/adr/0016-second-gel-et-reutilisation-des-runs.md` : pourquoi réutiliser les runs de décembre, et quand y renoncer.
- Limite connue : l'environnement de l'outil n'est pas une condition ; un test exige seulement qu'il soit celui des runs sans cadrage, sauf `NO_PROXY`.
