# #133 · Étape 4 · Comparaison HAR (résultat relevé)

## Objectif

Une migration peut afficher les bons écrans et envoyer au serveur autre chose
que le legacy : un champ oublié, ou tout le dossier renvoyé à chaque
enregistrement. La porte `har-comparison` relève les valeurs que le navigateur
envoie pendant l'oracle et les compare à celles envoyées au legacy. Le résultat
est relevé, sans jugement.

## Notions à connaître

- **HAR** : le journal des requêtes d'un navigateur, écrit ici par Playwright,
  un par scénario
  ([Playwright, `recordHar`](https://playwright.dev/docs/api/class-browser#browser-new-context-option-record-har)).
- **Corps de requête** : JSON, formulaire encodé, multipart ou `text/plain`
  transportent les mêmes valeurs sous des formes différentes
  ([MDN, POST](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Methods/POST)).
- **WebSocket** : une connexion ouverte par une requête HTTP, puis des trames,
  texte (opcode 1), binaire (opcode 2) ou de continuation (opcode 0)
  ([RFC 6455](https://www.rfc-editor.org/rfc/rfc6455)).
- **NFC** : une forme Unicode unique pour un même caractère accentué
  ([UAX #15](https://unicode.org/reports/tr15/)).
- **Syntaxe de décomposition** : `push(...liste)` passe chaque élément en
  argument, et une longue liste dépasse la pile d'appels
  ([MDN, Spread syntax](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Spread_syntax)).

## Ce qui a été construit

- `gates/sent-values.ts` : le décodage d'un HAR (URL, corps, trames), la
  normalisation, les corps non lus et les origines.
- `gates/har-comparison.ts` : la porte, sa préparation, la comparaison par
  ensembles et ses dix nombres. Elle suit la valeur témoin dans
  `gates/registry.ts`.
- `gates/expected-payloads.json` et `scripts/expected-payloads.ts` : la
  référence, extraite de l'exécution 46764849856 de l'oracle sur le legacy
  (commit 6977aa4), et le script qui la refait.
- `tests/gates/sent-values.test.ts`, `tests/gates/har-comparison.test.ts` et
  `tests/fixtures/probe133-2d0d5ef/` : les tests et le HAR de la sonde.
- `fixtures/defective-candidates/har-*` : quatre candidats défectueux, leurs
  cas dans `scripts/measure-cases.ts` et leur groupe dans
  `.github/workflows/measures.yml`.
- `docs/specs/04-gates.md`, `PROTOCOL.md` : précisions, « Pour l'étape 5 »,
  limites. `PROTOCOL.md` reçoit aussi une limite de la porte ESLint (#180).

## Les choix faits et pourquoi

- **Compter à part ce qui est illisible**, au lieu de rendre la porte
  `not-evaluable` (proposition écartée en revue de conception) : un seul corps
  en `Blob` aurait effacé tous les écarts. L'étape 5 devra le pénaliser.
- **Un ensemble de valeurs par scénario**, pas un compte d'envois : le nombre
  de requêtes varie sans raison métier (relectures, requêtes répétées).
- **Décoder par le contenu**, jamais par le `Content-Type` : c'est le candidat
  qui l'écrit.
- **Écritures comptées à part** : le numéro de dossier part aussi dans la
  recherche, et masquerait son oubli à l'enregistrement.
- **Segments de chemin** : ils satisfont une valeur manquante et comptent en
  `extraDataset`, jamais en `extra`. Le candidat d'essai met le numéro dans le
  chemin, et les autres segments sont des mots de route.
- **Lire le contenu des HAR dans l'examen** : la revue de conception demandait
  qu'un HAR illisible soit une erreur de préparation. Seule sa présence y est
  vérifiée. Son contenu vient du trafic du candidat, qui aurait pu rendre la
  mesure invalide (règle 7).
- **Libellés de statut lus dans `Status.java`** : `ApplicationResources.properties`,
  cité par la revue, ne les contient pas.
- **Référence extraite d'une exécution de CI** de `main`, pas d'une exécution
  locale : arbre propre et artefacts citables. L'exécution 46763321570 donne
  les mêmes valeurs.

## Difficultés rencontrées

- **HEAD détaché et pile occupée** : au retour de la revue, le dépôt était sur
  `origin/main` détaché et un candidat tournait. La pile venait du worktree de
  #166. Les sondes ont attendu la fin de sa chaîne.
- **Vitest refusé** : il ne tourne que sous le verrou du banc, alors tenu. Les
  premiers rouges ont été observés après l'écriture du code, en le mettant de
  côté ; les rouges des corrections de revue l'ont été avant le code.
- **Deux mutants survivants** sur dix-neuf : un corps `Content-Encoding` et une
  partie fichier gardée par le HAR n'étaient pas testés. Deux tests ajoutés.
- **Référence à `observedMeasure`** hors de sa portée dans
  `tests/measure-cases.test.ts`, puis conversion refusée par le typage : déplacée
  et réécrite. Le commit a841fed ne passait pas `npm run typecheck`, corrigé
  par 0721c9e.
- **Revue spec, bloquant** : `push(...liste)` levait `RangeError` sur un corps
  de 130 000 valeurs, et la porte finissait en erreur avec tous ses nombres
  perdus. Remplacé par une boucle, testé avec 300 000 valeurs.
- **Revue spec** : un texte en base64 ou une URL passaient pour un formulaire
  et leur valeur disparaissait. Le texte entier devient une valeur.
- **Revue spec** : un formulaire `text/plain` d'un seul champ, ou à champ
  multiligne, était mal lu. Un lecteur propre a été écrit.
- **Revue spec** : le texte après la fermeture d'un multipart était perdu. Le
  corps entier devient alors une valeur.
- **Revue normes** : le cas du candidat d'essai attendait dix zéros, alors que
  l'issue prévoyait une valeur relevée sans attente. L'attente est retirée.

## Leçons

- Une liste dont le candidat choisit la longueur ne se passe jamais en
  arguments : le bloquant de la revue spec le montre.
- Une mutation volontaire du code dit ce que les tests ne regardent pas : deux
  trous trouvés, alors que tout était vert.
- Reconnaître un format à sa forme demande des contre-exemples : le base64 et
  l'URL ressemblaient à un formulaire.
- Lancer le typage avant le commit, pas seulement les tests : Vitest passait
  sur a841fed, pas `tsc`.
- Avant de toucher à la pile, lire le verrou et l'origine des conteneurs : ce
  jour-là, ils appartenaient à une autre session.

## Vérifier soi-même

- Les tests de la porte, sous le verrou du banc :

  ```sh
  npm test -- tests/gates/sent-values.test.ts tests/gates/har-comparison.test.ts
  ```

  Observé au commit e4ca78b : `Test Files  2 passed (2)`, `Tests  108 passed (108)`.

- La référence se refait à l'identique depuis l'exécution de CI qui l'a
  produite :

  ```sh
  gh run download 46764849856 -n oracle -D /tmp/o
  node scripts/expected-payloads.ts /tmp/o/results/oracle/*.json /tmp/o/.oracle-artifacts/*/
  git status --short gates/
  ```

  Observé : aucune ligne, le fichier versionné est inchangé.

- Une mesure d'un candidat défectueux, pile montée par `npm run stack:up` :

  ```sh
  node scripts/run-measure-case.ts har-full-dossier
  ```

  Observé au commit a841fed, arbre propre (mesure
  `20261201T233150Z-a841fed-defective-candidates-har-full-dossier`) : « is the
  expected measure (completed, ok, exit code 0) », avec `extraDataset: 18`,
  `extraDatasetOnWrites: 18` et `missing: 0`. Les mêmes mesures donnent 0
  écart à la référence et au candidat d'essai, `unreadBodies: 41` à `har-blob`,
  `foreignOrigins: 1` à `har-foreign-origin`, et `extraDatasetOnWrites: 44` à
  `har-websocket`.

## Pour aller plus loin

- #100 : l'étalonnage des délais, celui de cette porte compris.
- ADR 0002 et ADR 0008 : ce que compare la porte, et la forme de son résultat.
- `PROTOCOL.md`, « Limites connues » : ce que la comparaison ne voit pas.
