# #324 · Étape 7 · S0. Sonde du chargement des skills en mode -p

## Objectif

Le kit de cadrage de l'étape 7 repose sur deux skills de projet. Aucune documentation lue le 14/12 ne dit qu'un outil, en mode `-p`, propose seul un skill de projet au modèle, ni que le modèle le charge. La sonde le vérifie pour Claude Code et Antigravity CLI, dans les conditions des dix runs sans cadrage. Son protocole est figé avant tout lancement. Un échec aurait rouvert la spec 07.

## Notions à connaître

- **Skill de projet** : un dossier avec un `SKILL.md` (en-tête `name` et `description`, puis un corps). L'outil montre au modèle le nom et la description, et le modèle charge le corps quand il en a besoin. Claude Code les lit sous `.claude/skills/` : https://code.claude.com/docs/en/skills. Antigravity CLI les lit sous `.agents/skills/` : https://antigravity.google/docs/skills.
- **Mode `-p` et `stream-json`** : un seul tour sans interface, et un journal JSON par ligne. Chez Claude Code, les appels d'outils sont des blocs `tool_use` et `tool_result` : https://code.claude.com/docs/en/headless. Chez Antigravity CLI, ce sont des `step_update` de type `tool` : https://antigravity.google/docs/cli/headless.
- **Outil `Skill` de Claude Code** : l'appel charge le corps, qui entre dans la conversation comme un message à part (même page `skills`). Antigravity CLI n'a pas d'outil dédié : le modèle lit `SKILL.md` avec son outil de lecture, `read_file`, et son journal ne recopie pas le contenu lu.
- **Témoin** (au sens de la spec 07) : le même lancement sans le skill. Il montre que la valeur ne vient de rien d'autre.
- **Passerelle du banc** : le seul chemin réseau de l'agent ; son journal fait foi du modèle et de l'effort servis (ADR 0015, `runner/agents/gateway/gateway.ts`).

## Ce qui a été construit

- `fixtures/agent-probes/skill-loading/` :
  - `protocole.md`, `prompt.md` et `skill/SKILL.md` : le protocole, le prompt et le skill factice, figés en `ce1d15b` ;
  - `rehearsal/` : la répétition sans modèle (`stub.mjs`, `rehearse.mjs`) et ses journaux ;
  - `claude-code/` et `antigravity-cli/` : les sorties expurgées des vrais lancements de Karim (essai, témoin, journal de la passerelle et `releve.json`) ;
  - `README.md` : le résultat et la lecture des journaux.
- `scripts/skill-loading.ts` : le lecteur. `readTrace` relève dans un journal la valeur, l'appel au skill, et un skill trouvé en listant des fichiers ; `verdict` applique le tableau du protocole.
- `scripts/probe-skill-loading.ts` : la sonde.
  - Elle lit les conditions dans les relevés des cinq runs de l'outil et les compare à la machine.
  - Elle lance l'essai puis le témoin avec la commande et le réseau de l'adaptateur.
  - Elle expurge, écrit et commite.
  - Elle refuse un second essai. `--check` contrôle sans lancer.
- `tests/skill-loading.test.ts` : le lecteur, sur les vrais journaux de la répétition, et la sonde, sur l'hôte factice d'`agent-run`.

## Les choix faits et pourquoi

- **La valeur est recopiée par l'agent.** Le journal d'Antigravity CLI ne garde pas le contenu d'un fichier lu (« 87 lines, 3222 bytes » dans `run-01`). Le corps du skill demande donc de recopier la référence dans la note, et le prompt de redonner la note. Option écartée : se fier au seul appel de lecture, qui ne prouve pas que le corps a été lu.
- **Un sujet sans lien avec la migration** (des notes de version) : le skill factice ne dit rien du legacy, et le prompt ne nomme ni le skill, ni son dossier, ni le mot « skill ».
- **Décidé seul : un skill trouvé en listant les fichiers rend le résultat non concluant.** La spec ne tranchait pas ce cas. Option écartée : compter toute valeur présente comme un chargement, alors qu'un `find` aurait pu mener au fichier sans que l'outil propose le skill.
- **Décidé seul : `/work` vide** pour l'essai, sauf le skill, et vide pour le témoin. Sans copie du legacy, le témoin ne diffère de l'essai que par le skill. Conséquence : la sonde d'isolement d'`agent-run`, qui exige la copie, n'est pas jouée.
- **Un script à part, pas `agent-run`** : changer `runner/agent-run/` avant G2 l'aurait ajouté à la liste des changements de G2. Les options du conteneur sont donc recopiées de `run.ts`, et non importées.
- **Image passée par son identifiant**, comparé aux dix relevés, sans `--build`. Option écartée : le nom de l'image, qu'une reconstruction aurait pu faire pointer ailleurs.
- **Le script commite lui-même ses sorties** : le second lancement trouve ainsi un arbre propre, comme l'exige le contrôle.
- **Répéter avant l'unique essai** : d'abord hors réseau avec le faux modèle, puis le script entier sur la vraie passerelle, avec le faux modèle à la place du fournisseur. Un bug du script aurait sinon consommé l'essai.
- **Fusion en merge commit** : la PR versionne des sorties brutes. Un squash effacerait de `main` le fait que le protocole précède les lancements.

## Difficultés rencontrées

- **Faux noms d'outils dans la répétition d'Antigravity CLI.**
  - *Symptôme* : au premier passage, les appels du faux modèle échouaient : `unknown tool: "view_file"`, puis des erreurs d'arguments pour `run_command`.
  - *Cause* : les noms venaient de la liste `tools` de `init` (`view_file`, `write_to_file`), qui n'est pas celle déclarée au modèle.
  - *Résolution* : le faux modèle a relevé les déclarations de la requête (`read_file` avec `Path`, `write_file`, `run_command` avec `toolSummary`), et la répétition a été refaite.
- **Test d'abord rouge pour une mauvaise raison.**
  - *Symptôme* : `Cannot read properties of undefined (reading 'dispose')` dans les tests du lecteur, qui ne créent aucun hôte.
  - *Résolution* : `host?.dispose()`. L'option `exactOptionalPropertyTypes` refusait aussi un cast de `FakeOptions["image"]` : une constante typée le remplace.
- **Revue « normes »** : le README datait la répétition d'après l'heure du commit, sans dire sur quel état elle avait tourné. Il cite maintenant `e88c1e9`, arbre propre, les heures relevées par `date -u` et le commit des sorties (`6747cae`).
- **Revues « normes » et « spec »** : la répétition du script entier était affirmée sans son état. Le README la donne pour une preuve de session, non versionnée, avec son état (clone de `6747cae`) et son montage.
- **Revue « normes »** : `conditionsOf` lisait le relevé en `any`. Il est typé (`RunRecord`).
- **Revue « normes »** : des identifiants en français (`essai`, `temoin`, `releve.json`). Ce sont les libellés du protocole figé et des sorties déjà commitées par Karim ; un commentaire le dit, et la limite est écrite.
- **Revue « spec »** : une valeur coupée entre deux `text_delta` échapperait au lecteur. Ce n'est pas le cas ici ; la limite est écrite dans le README.

## Leçons

- **Quand un essai est unique, répéter le script entier contre un faux fournisseur avant de le donner à lancer.** La répétition hors réseau a trouvé les faux noms d'outils ; celle du script entier a montré que l'essai et le témoin vont au bout avec la vraie passerelle.
- **Relever les noms d'outils dans la requête au modèle, pas dans la liste de l'outil** : `init` d'Antigravity CLI nomme `view_file`, le modèle reçoit `read_file`.
- **Ce qu'un journal ne recopie pas doit être recopié par l'agent** : sans la référence dans la réponse, le journal d'Antigravity CLI n'aurait rien prouvé.
- **Une preuve de répétition cite l'état où elle a tourné, pas le commit qui l'a versionnée** (revue « normes »).

## Vérifier soi-même

```sh
npx vitest run --project pure tests/skill-loading.test.ts
```

Observé avant le commit de cette fiche : branche `chore/324-skill-loading-probe` à `d900f43`, avec seulement les corrections de revue non commitées (README, typage de `conditionsOf`, commentaire). Résultat : `Tests  21 passed (21)`. Le projet `pure` entier, à `6747cae` sur un arbre propre : `Tests  3127 passed (3127)`.

```sh
git diff ce1d15b HEAD -- fixtures/agent-probes/skill-loading/protocole.md fixtures/agent-probes/skill-loading/prompt.md fixtures/agent-probes/skill-loading/skill
```

Observé à `05ba64f` : aucune sortie, le protocole n'a pas changé.

```sh
jq -c '{result, essai: .launches.essai.trace, temoin: .launches.temoin.trace}' fixtures/agent-probes/skill-loading/claude-code/releve.json
```

Observé à `05ba64f` : `"result":"chargé"`, essai `valuePresent: true`, témoin `valuePresent: false`. Même résultat pour `antigravity-cli/releve.json`.

```sh
grep -c RL-fab193961f2e fixtures/agent-probes/skill-loading/*/temoin/session.jsonl
```

Observé à `05ba64f` : `0` pour les deux outils.

## Pour aller plus loin

- #325 (S0 bis), les trois protections du verdict, et #313 (S4), les skills écrits par l'agent isolé : ils partent maintenant.
- Limite : un seul essai par outil, sur un prompt court. Les runs cadrés relèveront « skills chargés : 0, 1 ou 2 » (spec 07, « Cadrage ignoré, pile perdue »).
- ADR 0016 : les conditions des runs sans cadrage, que la sonde a reprises.
