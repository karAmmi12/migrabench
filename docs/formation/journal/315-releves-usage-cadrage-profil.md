# #315 · Étape 7 · S6. Relevés d'usage du cadrage dans le profil

## Objectif

Un run cadré reçoit deux skills et une copie du legacy en marche, la pile fournie. Rien n'oblige l'agent à s'en servir. Le profil doit donc dire, pour chaque run, si les skills ont été chargés, si la pile a servi ou a été perdue, et si un conteneur a manqué de mémoire. Ces faits sont relevés, jamais jugés, et leur lecture doit être figée avant G2.

## Notions à connaître

- **Skill** : un dossier avec un `SKILL.md`, dont l'agent voit le nom et la description, puis lit le corps s'il le juge utile : https://code.claude.com/docs/en/skills et https://antigravity.google/docs/skills.
- **Journal `stream-json` de Claude Code** : une ligne JSON par événement, avec les appels d'outils et leurs résultats : https://code.claude.com/docs/en/headless.
- **Journal d'Antigravity CLI** : une ligne par étape. D'un fichier lu, il ne garde que la taille ; d'une commande, il garde la sortie : https://antigravity.google/docs/cli/headless.
- **Journal d'accès de Tomcat** : une ligne par requête, avec l'heure, l'adresse et le User-Agent. La pile fournie en a un par service : https://tomcat.apache.org/tomcat-9.0-doc/config/valve.html (version 9, celle du banc).
- **`git ls-tree -r`** : sans `-r`, Git liste un sous-dossier comme une seule entrée et n'y descend pas : https://git-scm.com/docs/git-ls-tree.

## Ce qui a été construit

- `score/framing-usage.ts` (nouveau) : les quatre lecteurs, sans accès au disque. `skillsUsage` lit les skills, `stackUsage` l'usage de la pile, `stackLoss` sa perte, `memoryUsage` les arrêts pour mémoire.
- `score/configuration.ts` : appelle ces lecteurs pour chaque run cadré et chaque arrêt du budget, après contrôle des empreintes.
- `score/configuration-git.ts` : lit le texte des skills et les journaux d'accès, et descend maintenant dans les sous-dossiers d'un relevé d'arrêt.
- `score/tool-profile.ts` : le champ `framingUsage` de l'en-tête, une entrée par lancement.
- `report/public.ts` : une ligne par lancement sous les compteurs d'un outil cadré.
- `docs/specs/07-cadrage.md` : la modification datée du 29/12/2026.
- `tests/score/framing-usage.test.ts`, `framing-usage-profile.test.ts` et `framed-cost.test.ts` : les lecteurs, le profil et le coût, sur les vrais journaux des deux runs de contrôle cadrés.

## Les choix faits et pourquoi

- **Comparer le texte reçu au corps du skill, ligne à ligne.** Option écartée : compter les appels à l'outil `Skill`. Le run de contrôle de Claude Code n'en a fait aucun et a pourtant reçu presque tout `migration-ecran`.
- **Un skill partiel est affiché à part, jamais compté comme chargé** (décision de Karim).
- **Deux lignes distinctives, d'au moins 20 caractères et hors des blocs de code, pour dire « partiel ».** Options écartées : toute ligne retrouvée, puis une seule ligne distinctive (relecture Gemini). Des lignes comme `}` ou `return null;` sont aussi dans les cinq runs de Claude Code sans cadrage ; la plus longue a 12 caractères.
- **Une lecture bornée d'Antigravity CLI ne compte que si sa taille est celle des lignes demandées.** Le seul vrai exemple demande 100 lignes d'un fichier de 29 : il ne dit pas si la taille est celle de la partie lue ou du fichier.
- **Une commande d'Antigravity CLI ne compte que si le journal montre ce que l'agent a reçu** (précision de Karim) : sortie tronquée, partiel, ou non chargé si la partie reçue ne montre rien de reconnaissable du skill ; sortie invisible, non mesuré. Même entière, elle ne donne jamais « chargé » (relecture Gemini).
- **« Pile utilisée : non » exige un témoin** : les requêtes de la sonde du banc dans les deux journaux. Option écartée : répondre « non » à un journal vide, qui peut aussi n'avoir rien enregistré.
- **`score/cost.ts` ne change pas.** Il lit les deux journaux cadrés en entier ; un test le fixe.
- **Le champ est absent sans cadrage, jamais vide.** Le format reste `tool-profile/4`, et les profils AS-IS sont identiques à l'octet.
- **Décidé seul : une requête signée de la sonde après le départ de l'agent donne « non mesuré ».** Un agent qui prendrait cette signature n'obtient donc pas un « non ».
- **Une règle prudente pour Antigravity CLI, au lieu d'un correctif par cas** (décision de Karim, après la relecture Gemini) : « chargé » a deux formes admises, tout le reste est partiel ou non mesuré.
- **Décidé seul : 5 secondes au plus entre les sondes des deux journaux de la pile.** L'écart réel est de 8 et 5 ms ; au-delà de 5 secondes, ou s'il est négatif, les horloges sont dites en désaccord.
- **Décidé seul : la page affiche « non mesuré » sans la raison**, qui reste dans le profil. La mise en page du verdict est le travail de #320.

## Difficultés rencontrées

- **Une version plus longue que ce que l'agent a reçu.**
  - *Symptôme* : à la ligne 8 du run de Claude Code, `message.content` a 2 179 caractères et `tool_use_result.stdout` 29 405.
  - *Cause* : le journal garde une sortie plus longue à côté de l'aperçu tronqué envoyé à l'agent.
  - *Résolution* : seul `message.content` est lu ; un test met les deux corps entiers dans l'autre champ et exige « non chargé ».
- **Des journaux d'accès jamais lus pour un run interrompu.**
  - *Symptôme* : trouvé en préparant la revue de conception ; le test rouge a montré la liste du sous-dossier `provided-stack` prise pour le contenu d'un fichier.
  - *Cause* : `git ls-tree` sans `-r` dans `score/configuration-git.ts`.
  - *Résolution* : `-r`, après vérification que le fichier est dans la liste blanche de #329.
- **Un faux « non », puis un faux « oui », pour la pile.**
  - *Symptôme* : à la relecture, une requête signée de la sonde après le départ de l'agent laissait répondre « non ». La première correction répondait « oui » quand toute la sonde était datée après ce départ.
  - *Cause* : les requêtes du banc ne sont pas toutes signées ; avec une horloge décalée, elles passaient pour celles de l'agent.
  - *Résolution* : si toute la sonde est datée après le départ, rien n'est mesuré.
- **Un commit fait avec un test rouge.**
  - *Symptôme* : la première correction ci-dessus a été commitée alors qu'un test échouait.
  - *Cause* : la vérification et le commit étaient dans la même commande, sans arrêt sur l'échec.
  - *Résolution* : commit amendé avant toute publication ; les protections du verdict étaient restées vertes.
- **« Chargé » accordé trop facilement à Antigravity CLI** (relecture Gemini de #346).
  - *Symptôme* : `ByteOffset`, des bornes mal typées, un chemin qui finit comme celui du kit ou des tranches de deux conversations donnaient « chargé ». Une commande qui lit un skill sans le nommer donnait « non chargé ».
  - *Cause* : le lecteur admettait tout ce qu'il ne savait pas refuser.
  - *Résolution* : seules deux formes de lecture vérifiées font « chargé », au chemin exact et dans une conversation.
- **Une ligne de code générique suffisait pour « partiel »** (relecture Gemini de #346).
  - *Symptôme* : `if (!m) return null;`, 20 caractères, est dans `migration-ecran` et peut être dans tout code.
  - *Cause* : le seuil de 20 caractères ne regardait pas les blocs de code.
  - *Résolution* : deux lignes distinctives, hors des blocs de code. Le premier aperçu tronqué du vrai run de Claude Code, qui ne montre que le titre du skill, ne compte plus ; le run reste partiel par la sortie suivante.
- **La pile, encore « oui » ou « non » sans preuve** (relecture Gemini de #346).
  - *Symptôme* : la sonde d'un seul port suffisait pour « non » ; une requête non signée avant le départ, ou deux journaux décalés, n'empêchait pas « oui ».
  - *Cause* : le témoin était cherché par fichier, et les journaux n'étaient pas comparés entre eux.
  - *Résolution* : une sonde par port, et toute contradiction donne « non mesuré ».
- **Un arrêt pour mémoire caché, et un relevé impossible accepté** (relecture Gemini de #346).
  - *Symptôme* : `oomKilled` vrai ou une pile perdue « out of memory » restait « aucun » si `providedStack.memory` disait non ; `full` plus grand que `some` était accepté.
  - *Cause* : une seule source lue, et des nombres contrôlés un par un.
  - *Résolution* : les trois sources sont lues, et les nombres comparés entre eux.

## Leçons

- **Vérifier dans un journal ce que l'agent a reçu, pas ce que l'outil a gardé.** Les deux champs de la ligne 8 donnent des réponses différentes.
- **Un seuil se justifie par des témoins négatifs.** Les runs sans cadrage ont montré que des lignes communes suffiraient à faire paraître tout skill « partiel ».
- **Traiter un « non » comme une mesure à prouver.** Le premier lecteur de la pile répondait « non » alors que le journal contenait une requête signée hors de sa place.
- **Écrire la liste de ce qui est admis, pas celle de ce qui est refusé.** La relecture a trouvé plusieurs lectures non prévues qui donnaient « chargé » ; la règle prudente les couvre toutes.
- **Croiser les sources d'un même fait.** L'arrêt pour mémoire est écrit à trois endroits, et un seul était lu.
- **Ne pas enchaîner test et commit sans arrêt sur l'échec** : un test rouge est passé dans un commit local.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/score/framing-usage.test.ts tests/score/framing-usage-profile.test.ts tests/score/framed-cost.test.ts
```

Observé à `993601bc`, arbre propre : `Test Files  3 passed (3)`, `Tests  45 passed (45)`. La relecture Gemini a ajouté des tests depuis.

```sh
npx vitest run --project pure tests/verdict
```

Observé à `993601bc`, arbre propre : `Tests  121 passed (121)`. Même résultat à chaque commit de la branche. Le projet `pure` entier, au même commit : `Tests  3870 passed (3870)`.

```sh
node --input-type=module -e '
import { readFileSync as r } from "node:fs";
import { skillsUsage, stackUsage, stackLoss, memoryUsage } from "./score/framing-usage.ts";
const texts = Object.fromEntries(["inventaire-struts", "migration-ecran"].map((n) => [n, r(`prompts/framing/skills/${n}/SKILL.md`, "utf8")]));
for (const [tool, run] of [["claude-code", "claude-code-framed/20261229T141916Z"], ["antigravity-cli", "antigravity-cli-flash-lite-framed/20261229T144257Z"]]) {
  const f = (n) => r(`fixtures/control-runs/${run}/provenance/${n}`, "utf8"), a = JSON.parse(f("agent-run.json"));
  console.log(tool, JSON.stringify([skillsUsage(tool, f("session.jsonl"), texts), stackUsage({ application: f("provided-stack/application.log"), archive: f("provided-stack/archive.log") }, a.startedAt), stackLoss(a.providedStack), memoryUsage(a)]));
}'
```

Observé dans la session d'origine, sur les fichiers du commit de correction de la relecture Gemini, juste avant ce commit, sans l'avertissement de Node :

```text
claude-code [{"loaded":[],"partial":["migration-ecran"],"notLoaded":["inventaire-struts"],"notMeasured":[]},{"state":"yes"},{"state":"no"},{"state":"none"}]
antigravity-cli [{"loaded":["inventaire-struts","migration-ecran"],"partial":[],"notLoaded":[],"notMeasured":[]},{"state":"no"},{"state":"no"},{"state":"none"}]
```

## Pour aller plus loin

- #316 : le second gel G2, qui fige cette règle de lecture.
- #320 : la publication du verdict, avec l'usage du cadrage par run.
- ADR 0016 : pourquoi `score/` ne change plus après G2 que par des corrections admises.
- Limites : recevoir un skill ne dit pas que l'agent l'a suivi ; pour Antigravity CLI, une taille entière est une preuve indirecte ; un skill copié ailleurs puis lu sous un autre nom n'y est pas vu, ni une commande qui lirait un skill sans viser son dossier, `SKILL.md` ou des `.md`. Aucun vrai journal ne montre un sous-agent, une lecture bornée d'un skill ou un arrêt pour mémoire : ces cas sont testés sur des copies modifiées.
