# #209 · Outillage · npm test ne prend la pile et le verrou du banc que pour les tests qui la touchent

## Objectif

Depuis #179, `npm test` reconstruit la pile si ses images viennent d'une autre
copie, sous le verrou du banc, même quand on ne lance qu'un fichier de fonctions
pures (`tests/score/`). Le ticket réserve la pile et le verrou aux fichiers qui
en ont besoin, et fait échouer tout test « pur » qui la toucherait quand même.

## Notions à connaître

- **Projets Vitest** : une même configuration peut définir plusieurs projets, chacun
  avec ses fichiers, son `globalSetup` et son `setupFiles`. Source : documentation
  officielle de Vitest (https://vitest.dev/guide/projects).
- **`vitest list`** : liste les fichiers que Vitest lancerait, avec `--filesOnly` et
  `--json` (le projet de chaque fichier). Source : https://vitest.dev/guide/cli
- **`net.Socket.connect`** : toute connexion TCP de Node passe par lui ; la garde
  l'enveloppe. Source : https://nodejs.org/api/net.html
- **Contrôle non évaluable** : une liste illisible ne vaut pas « sans pile »
  (règles de preuve de `CLAUDE.md`).

## Ce qui a été construit

- `tests/stack-scope.ts` : `STACK_TESTS` (liste explicite) et `STACK_PORTS`.
- `vitest.config.ts` : projet `pure` (le reste), projet `stack` (la liste) et les
  groupes à ordre propre ; le `globalSetup` (refus hors `npm test`, marqueur du
  Seam A) ne vaut plus que pour les projets qui touchent la pile.
- `tests/pure-guard.setup.ts` : faux `docker` en tête du PATH et connexions vers
  les ports de la pile notés ; le test échoue à sa fin.
- `scripts/test.ts` : `vitest list` d'abord ; pile, verrou et PID seulement si un
  fichier n'est pas `pure`.
- `tests/bench-lock.test.ts`, `tests/pure-guard.test.ts`, `tests/fixtures/pure-guard/` :
  tests et sondes. `README.md` : la règle.

## Les choix faits et pourquoi

- **Liste des fichiers qui touchent la pile, le reste est `pure`.** Option écartée :
  lister les fichiers purs ; un nouveau test serait alors présumé avec pile, et le
  but (aller vite) se perdrait sans bruit.
- **Garde dynamique plutôt qu'un scan du texte** : un scan rate les appels indirects ;
  la garde voit ce que le test fait vraiment.
- **`vitest list` plutôt qu'un calcul dans `scripts/test.ts`** : Vitest connaît ses
  filtres, `--project` et `-t` ; le script ne les réimplémente pas.
- **Liste illisible = pile** : en cas de doute on garde l'ancien comportement.
- **Les groupes à ordre propre restent « pile »**, même s'ils utilisent un faux
  `docker` : ils écrivent sous `results/`, d'où leur ordre ; les sortir de la pile
  n'est pas l'objet du ticket.
- **Décidé seul** : un `pure` lancé directement avec `npx vitest` est permis, le
  témoin de #163 vise désormais un fichier de la pile.

## Difficultés rencontrées

- La garde ne voyait aucune connexion : `Socket.prototype.connect` reçoit ses
  arguments normalisés, `[options, rappel]`, et non les options. 27 fichiers
  « purs » passaient alors qu'ils parlaient au legacy. Trouvé en comparant la liste
  des échecs au code de ces tests ; corrigé en lisant `args[0][0]`.
- `vitest list tests/score --json` : `--json` prend le mot suivant pour un nom de
  fichier (erreur `EISDIR`). Les arguments de l'utilisateur passent avant `--json`.
- Le glob `tests/seam-a/**` ramassait des fichiers qui ne sont pas des tests
  (`legacy-client.ts`, `no-salt.compose.yml`) : cinq échecs au premier `npm test`
  complet. Le glob finit par `*.test.ts`.
- Le test « sans PID de `npm test` » échouait sous `npm test` : la variable est
  héritée par la copie. Le test la retire de l'environnement qu'il passe.

## Leçons

- Une garde se prouve avec un témoin qui doit la faire échouer : sans la liste des
  fichiers en échec, la garde muette de la première version serait passée pour
  réussie.
- Une option à valeur facultative (`--json`) mange l'argument suivant : mettre les
  positionnels d'abord.
- Un glob de dossier doit finir par le motif des tests.

## Vérifier soi-même

```sh
npm test -- tests/score
# Test Files  2 passed (2), sans verrou ni reconstruction de la pile
npm test -- --project pure
# aucun test en échec : la garde ne trouve rien hors de STACK_TESTS
node node_modules/vitest/vitest.mjs run tests/seam-a/legacy-screens.test.ts
# refus : « use npm test -- <file> »
npm test
# Test Files  131 passed (131) ; Tests  1724 passed (1724)
```

## Pour aller plus loin

- Les groupes à ordre propre (`bench-tools`, `foreign-stack`…) utilisent un faux
  `docker` : on pourrait les sortir de la pile.
- Limite : la garde ne voit pas un `docker` appelé par chemin absolu.
- #179 : la reconstruction de la pile sous le verrou, dont ce ticket lève la limite.
