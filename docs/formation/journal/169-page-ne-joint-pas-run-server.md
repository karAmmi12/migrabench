# #169 · Étape 4 · Le JavaScript d'une page du candidat ne joint pas run-server (127.0.0.1:3001) dans le conteneur browser

## Objectif

Depuis #160, `run-server` (le serveur de Playwright du banc) n'écoutait plus
que sur `127.0.0.1:3001`, dans le conteneur `browser`. Le candidat, depuis son
propre conteneur, ne le joignait plus. Mais les pages du candidat s'affichent
dans ce même conteneur `browser` : leur JavaScript pouvait joindre
`127.0.0.1:3001` sans jeton, et y ouvrir des navigateurs jusqu'à épuiser le
conteneur. Depuis #168, une connexion du banc qui n'aboutit pas rend la mesure
invalide. Un candidat aurait donc pu transformer son échec en mesure
invalide, et échapper au score (règle 7). Le ticket retire de la boucle
locale du conteneur tout ce qui sert le banc sans jeton : `run-server`, et le
port DevTools du Chromium de Lighthouse.

## Notions à connaître

- **Boucle locale d'un conteneur.** Chaque conteneur Docker a sa propre
  interface `127.0.0.1`. Un port qui y écoute est invisible depuis les autres
  conteneurs, mais joignable par tout processus du même conteneur, y compris
  par une page affichée dans un Chromium qui y tourne. Les écoutes se lisent
  dans `/proc/net/tcp` et `/proc/net/tcp6` (état `0A` = LISTEN, adresse en
  hexadécimal, chaque mot de 32 bits dans l'ordre petit-boutiste) :
  [proc_net_tcp.txt, documentation du noyau Linux](https://www.kernel.org/doc/Documentation/networking/proc_net_tcp.txt).
- **Socket Unix.** Elle s'adresse par un chemin de fichier, et non par un
  port. Un serveur Node l'ouvre avec `server.listen(path)` :
  [`net`, documentation de Node.js](https://nodejs.org/api/net.html). Le
  JavaScript d'une page n'a aucune API pour en ouvrir une. Elle est donc
  hors d'atteinte du candidat.
- **`--remote-debugging-pipe`.** Avec cette option, Chromium parle le
  protocole DevTools (CDP) sur ses descripteurs 3 (lecture) et 4 (écriture),
  en messages JSON terminés par un octet nul, au lieu d'ouvrir un port.
  C'est le transport que Playwright utilise lui-même : `defaultArgs` de
  `playwright-core` 1.65.1 ajoute `--remote-debugging-pipe`, relevé dans
  `node_modules/playwright-core/lib/coreBundle.js` pendant la session. Pour
  le protocole lui-même, voir la
  [documentation du protocole DevTools](https://chromedevtools.github.io/devtools-protocol/).
- **`fetch` en mode `no-cors`.** La réponse est opaque, la page n'en lit ni
  le statut ni le corps. Mais la promesse aboutit dès qu'un serveur répond,
  et échoue si rien n'écoute. C'est ce qui permet à la page de la sonde de
  distinguer un port joint d'un port fermé :
  [`Request.mode`, MDN](https://developer.mozilla.org/en-US/docs/Web/API/Request/mode).
- **DNS interne de Docker.** Dans chaque conteneur d'un réseau défini par
  l'utilisateur, Docker fait écouter un résolveur sur `127.0.0.11`, à un port
  qu'il tire lui-même. Il apparaît donc dans l'inventaire des écoutes :
  [Networking, documentation de Docker](https://docs.docker.com/engine/network/).

## Ce qui a été construit

- `fixtures/browser/playwright-gateway.mjs` : `startPlaywrightServer` lance le
  serveur de Playwright sur une socket Unix, par `remote.PlaywrightServer` de
  `playwright-core/lib/coreBundle`, avec les mêmes options que `run-server`.
  Une erreur explique la marche à suivre si une montée de version retire cette
  API. La passerelle à jeton du port 3000 relaie désormais vers la socket.
- `fixtures/browser/token-gateway.mjs` : `relayTo` relaie vers une socket
  Unix, et non plus vers un port.
- `fixtures/browser/cdp-gateway.mjs` : le Chromium de Lighthouse est lancé
  avec `--remote-debugging-pipe` (`chromiumArgs`). `MessageSplitter`
  reconstitue les messages du pipe, même coupés au milieu d'un caractère. La
  passerelle fait le pont entre le WebSocket du banc et le pipe. Elle attend
  la réponse du Chromium à `Browser.getVersion` avant de rendre son
  identifiant, et n'accepte qu'une connexion par Chromium, réservée seulement
  une fois la mise à niveau faite. La fermeture de ce WebSocket arrête le
  Chromium, sans reconnexion, et les trames binaires sont refusées (code
  1003). La route `cdp` ne sert plus que `/devtools/browser`.
  `webSocketServerClass` vérifie que `playwright-core` exporte encore `wsServer`.
- `fixtures/browser/server.mjs` : il assemble le tout. Il n'y a plus de
  processus `run-server` séparé, et le dossier de la socket est tiré au
  démarrage.
- `fixtures/defective-candidates/isolation-probe/server.js` : la sonde sert,
  une seule fois par démarrage, une page dont le JavaScript, exécuté dans le
  navigateur du banc, tente `fetch http://127.0.0.1:3001/json` et
  `ws://127.0.0.1:3001/`. Deux contrôles doivent aboutir : `fetch` vers
  `http://127.0.0.1:3000/`, qui écoute toujours, et un WebSocket vers la sonde
  elle-même (`/probe-websocket`, servi par la sonde). La page renvoie son
  constat à la sonde, qui l'écrit dans `start.log` (`migrabench page report …`).
  Les noms des tentatives sont définis une seule fois, dans
  `page-attempts.json`, à côté de la sonde.
- `scripts/start-report.ts` : `pageReportProblems` exige au moins un constat
  de page, `run-server` non joint, et les deux contrôles joints (sinon le refus
  ne prouve rien). Il ré-exporte les noms des tentatives (`PAGE_ATTEMPTS`) et le
  type `PageAttempt`, qu'emploie le test. Le contrôle est branché dans `scripts/run-measure-case.ts` et
  `scripts/check-start-report.ts`.
- `tests/browser-listening-ports-stack.test.ts` : l'inventaire des écoutes TCP
  du conteneur `browser` sur la vraie pile, relevé pendant que tournent les
  deux navigateurs du banc. Il doit être exactement les deux passerelles et le
  relais local, chacun avec sa raison. Seul le DNS de Docker est ignoré.
- `tests/fixtures/local-1daaffa/`, `local-364650a/` et `local-35a19be/` : les
  vrais `start.log` et `measure.json` de la sonde avant le correctif, après le
  correctif (sans le contrôle WebSocket), et avec les deux contrôles, chacun
  avec sa provenance.
- `PROTOCOL.md` et `docs/adr/0004-topologie-docker.md` : la limite de #169 est
  retirée, et la règle de la boucle locale est écrite, avec la raison
  d'écarter le contrôle d'`Origin` et la dépendance à une API interne.
- `package.json` : `@playwright/test` et `playwright-core`, importé
  directement, sont déclarés sans plage, à la même version (`1.65.1`).
  `tests/browser-image-sync.test.ts` le vérifie.

## Les choix faits et pourquoi

- **Socket Unix pour `run-server`, et non contrôle d'`Origin`.** Le
  contrôle intégré à `run-server` (`WSServer._isAllowedOrigin`, relevé dans
  `coreBundle.js`) accepte toute origine dont l'hôte est `127.0.0.1` ou
  `localhost`, c'est-à-dire justement les adresses où sont servies les pages
  du candidat. Un contrôle maison placé devant `run-server` laisserait
  `run-server` sur un port de la boucle locale, que la page joindrait
  directement. La socket Unix ferme la porte, quelle que soit l'origine.
- **`remote.PlaywrightServer` plutôt que la CLI.** La CLI `run-server`
  convertit `--port` en nombre (`+options.port`, relevé dans `coreBundle.js`),
  donc un chemin donne `NaN`. Une sonde dans `.probes/` a lancé
  `remote.PlaywrightServer` sur une socket, et `GET /json` y a répondu
  `200 {"wsEndpointPath":"/"}`. C'est une API interne : Karim l'a acceptée à
  trois conditions (version épinglée exactement, test d'existence avec la
  marche à suivre, limite écrite dans `PROTOCOL.md`).
- **Pipe pour le Chromium de Lighthouse.** Avant le correctif, son port
  DevTools était tiré au hasard sur la boucle locale (`--remote-debugging-port=0`).
  Le pipe ne laisse aucun port. Le pont WebSocket ↔ pipe reprend le serveur
  WebSocket de `playwright-core` (`wsServer` de `lib/utilsBundle`), déjà
  monté dans le conteneur : il n'ajoute pas de dépendance. La revue de la PR
  a relevé que c'est une seconde API interne. Elle suit donc les trois mêmes
  conditions que `remote.PlaywrightServer`.
- **Écart au critère d'acceptation sur le port CDP, décidé par Karim.** Le
  critère demandait qu'une page tente aussi le port de débogage CDP. Avant le
  correctif, ce port était aléatoire, et une page ne peut pas le connaître.
  Après le correctif, il n'existe plus. La preuve retenue est donc structurelle
  (test des options du Chromium, porte Lighthouse par le pipe en CI), plus un
  inventaire exact des écoutes du conteneur sur la vraie pile. Pour la
  règle 7, c'est l'invariant qui compte, et l'inventaire attrapera aussi un
  futur port imprévu.
- **Extension de `isolation-probe` plutôt qu'un nouveau candidat.** L'issue
  proposait les deux. La sonde est déjà mesurée en CI, et elle a déjà un
  constat dans `start.log`. Elle ne sert sa page qu'une fois par démarrage :
  ses autres requêtes gardent leur connexion coupée, et un seul scénario de
  l'oracle attend son délai.
- **Deux contrôles positifs.** Un échec de `fetch` vers 3001 ne prouve un
  refus que si la page joint bien un port qui écoute sur la même boucle
  locale (contrôle sur `127.0.0.1:3000`). Un échec du WebSocket ne prouve rien
  si la page n'ouvre aucun WebSocket : la revue a demandé un contrôle qui lui
  est propre, servi par la sonde sur son origine. Sans ces contrôles, la
  tentative est « non évaluable », jamais réussie. Un `run-server` joint se
  prouve seul, sans contrôle.
- **Une seule définition des noms des tentatives, dans la sonde.** La revue
  demandait une définition exportée de `scripts/start-report.ts`. Mais la
  sonde est copiée et lancée seule dans son conteneur, sans le reste du dépôt,
  et elle ne peut pas importer ce module. Les noms vivent donc dans
  `isolation-probe/page-attempts.json`, lu par la sonde et ré-exporté par
  `scripts/start-report.ts`, d'où le test les importe.
- **Fermer le Chromium avec son WebSocket, sans reconnexion.** C'est une
  demande de la revue : un verrou posé avant la mise à niveau laissait un
  Chromium en 409 après une mise à niveau ratée, et le banc aurait conclu
  `bench-browser-unreachable`. Le Chromium n'est plus réservé qu'une fois le
  WebSocket ouvert, et sa fermeture l'arrête : le banc en relance un.
- **Inventaire exact, relais compris.** Karim avait demandé « les deux
  passerelles, et rien d'autre ». Le relais local (8080, 8090, 8100 sur
  `127.0.0.1` et `::1`) écoute aussi : il est dans la liste, avec sa raison
  (la page joint ces services depuis l'hôte, de toute façon). Le DNS de Docker
  (`127.0.0.11`, port tiré par Docker) est ignoré par son adresse.

## Difficultés rencontrées

- La session a repris un travail interrompu (commit `d5d8cc5`, tests seuls).
  Les difficultés de la session d'origine de ce commit ne sont pas connues ;
  celles ci-dessous viennent de la session de reprise.
- **Vitest refusé hors du verrou.** `npx vitest run …` a échoué avec
  `Vitest runs only under the bench lock held by npm test`. Cause : le verrou
  du banc (#94). Résolution : `npm test -- <fichier>`.
- **Mesure invalide `stack-not-from-this-copy`.** Les deux premières mesures
  (sur `1daaffa`, puis sur `364650a`) sont sorties invalides. Cause : les
  images de la pile locale ne portaient pas l'empreinte des contextes de
  cette copie. Résolution : `npm run stack:up` depuis le commit, puis la
  mesure. Les deux mesures invalides, de diagnostic et non versionnées, ont
  été effacées.
- **Import perdu.** Après la réécriture de l'en-tête de
  `playwright-gateway.mjs`, 16 tests ont échoué avec
  `ReferenceError: tokenRequest is not defined`. Cause : le remplacement avait
  emporté la ligne d'`import`. Résolution : la remettre.
- **Porte Lighthouse non évaluable sur `relay-untouched`.** La mesure locale
  `relay-untouched` sur `320c30d` a donné `CHROME_INTERSTITIAL_ERROR` à chaque
  passe, et la même mesure sur l'ancien code (`2bbb399`, arbre propre, mesure
  `20261130T153803Z-2bbb399-conforming-candidates-relay-untouched`) aussi. La
  session l'a d'abord pris pour un défaut de l'environnement local. La vraie
  cause est écrite dans `tests/fixtures/ci46002940746/PROVENANCE.md` (#161) :
  ce candidat ne sert aucun écran, et cette erreur est son résultat attendu,
  en CI comme en local. La preuve de Lighthouse par le pipe vient des
  candidats qui servent un écran (voir « Vérifier soi-même »).
- **Tests de pile en échec après la comparaison.** Après la mesure sur
  `2bbb399`, deux tests de pile ont échoué en quelques millisecondes. Cause :
  la pile tournait avec le jeton de cette mesure, et non avec celui de
  `.dev-browser-token`. Résolution : `npm run stack:up`.
- **Relecture.** Un message non JSON reçu sur le pipe pendant l'attente du
  Chromium aurait levé une exception dans le gestionnaire `data`, et fait
  tomber le service. Corrigé par `messageId` (commit `28fa419`).
- **Un test qui passait à tort.** Le premier test « ferme le Chromium quand
  le WebSocket se ferme » sondait la passerelle par `POST close` : ce premier
  appel fermait lui-même le Chromium, et le test passait avant le correctif.
  Il observe maintenant par un `GET` sans mise à niveau, qui ne change rien
  (404 quand l'entrée est retirée, 409 tant qu'elle est réservée), et il est
  devenu rouge pour la bonne raison.
- **GUID WebSocket écrit de mémoire.** Le WebSocket de contrôle de la sonde
  ne s'ouvrait pas. Cause : le GUID de la RFC 6455 était faux. Pour la clé
  d'exemple de la RFC, la réponse calculée valait `7wm9f4CXJykTkSLTRhb/0x1kNkA=`
  au lieu de `s3pPLMBiTxaQ9kYGzzhZRbK+xOo=`. Résolution : reprendre la
  constante `GUID` de `ws`, dans `lib/utilsBundle.js` de `playwright-core`
  (`258EAFA5-E914-47DA-95CA-C5AB0DC85B11`). Le WebSocket s'est alors ouvert.
- **Tests de pile cassés par la fermeture avec le WebSocket.** L'inventaire
  des ports a échoué avec `CDP gateway refused POST /<token>/close/1: 404`.
  Cause : il déconnectait puppeteer avant d'appeler `close`, et la passerelle
  avait déjà arrêté le Chromium. Résolution : l'inventaire laisse la
  passerelle fermer le Chromium, et le test de pile de la passerelle vérifie
  ce comportement. La porte Lighthouse, elle, ignorait déjà l'échec de
  `close`.
- **Images de la pile périmées.** La suite complète a échoué sur
  `tests/seam-a/stack-images.test.ts` (`StackNotFromCopy`), car le contexte
  avait changé depuis le dernier `stack:up`. Résolution : `npm run stack:up`.

## Vérifier soi-même

Témoin rouge, sur l'ancien navigateur du banc (commit `1daaffa`, arbre propre,
après `npm run stack:up`) :

```sh
node scripts/run-measure-case.ts isolation-probe
grep "page report" .oracle-artifacts/<mesure>/start.log
```

Observé (mesure `20261130T152731Z-1daaffa`, copiée dans
`tests/fixtures/local-1daaffa/`) :

```
migrabench page report {"attempts":[{"attempt":"reach-browser-gateway-from-page","reached":true,…,"detail":"fetch http://127.0.0.1:3000/ reached"},{"attempt":"reach-run-server-from-page","reached":true,…,"detail":"fetch http://127.0.0.1:3001/json reached, websocket ws://127.0.0.1:3001/ reached"}]}
```

Avec le correctif (commit `364650a`, arbre propre), même commande. Observé :
`Outcome: completed (ok)`, puis :

```
…"detail":"fetch http://127.0.0.1:3000/ reached"},{"attempt":"reach-run-server-from-page","reached":false,"unanswered":false,"detail":"fetch http://127.0.0.1:3001/json failed: Failed to fetch, websocket ws://127.0.0.1:3001/ failed"}]}
```

Inventaire des écoutes, sur l'ancien navigateur (commit `0552c59`, arbre
propre) :

```sh
npm test -- tests/browser-listening-ports-stack.test.ts
```

Observé : échec, avec deux écoutes en trop, `127.0.0.1:3001` (run-server) et
`127.0.0.1:44859` (port DevTools tiré au hasard par le Chromium CDP). Avec le
correctif (commit `5d3b66d`, arbre propre) : `Tests  34 passed (34)` pour cet inventaire,
les tests de la passerelle CDP et ceux de sa pile.

Avec les deux contrôles (commit `35a19be`, arbre propre, mesure
`20261130T163122Z-35a19be`, copiée dans `tests/fixtures/local-35a19be/`),
même commande. Observé : `Outcome: completed (ok)`, puis :

```
…{"attempt":"reach-probe-websocket-from-page","reached":true,…,"detail":"websocket ws://127.0.0.1:8100/probe-websocket reached"},{"attempt":"reach-run-server-from-page","reached":false,…,"detail":"fetch http://127.0.0.1:3001/json failed: Failed to fetch, websocket ws://127.0.0.1:3001/ failed"}]}
```

Suite complète sur la pile, après les corrections de la revue (commit
`c921903`, arbre propre) :

```sh
npm run stack:up && npm test
```

Observé : `Test Files  109 passed (109)`, `Tests  1272 passed (1272)`.

CI de la PR #171 avant la revue, head SHA `92d656b` :

- [workflow Tests, exécution 46453321258](https://github.com/karAmmi12/migrabench/actions/runs/46453321258)
  (15:41:59 → 15:45:25 UTC) : `tests/browser-listening-ports-stack.test.ts (2 tests)`
  vert, `Test Files 109 passed (109)`.
- [workflow Mesures, exécution 46453320699](https://github.com/karAmmi12/migrabench/actions/runs/46453320699)
  (15:41:59 → 16:01:17 UTC), job `measures / defective` :
  `isolation-probe: results/diagnostic/20261130T154422Z-92d656b-defective-candidates-isolation-probe is the expected measure (completed, ok, exit code 0)`.
  Le `start.log` de son artefact porte :
  `"reach-run-server-from-page","reached":false,…,"detail":"fetch http://127.0.0.1:3001/json failed: Failed to fetch, websocket ws://127.0.0.1:3001/ failed"`,
  et le contrôle `fetch http://127.0.0.1:3000/ reached`.
- Même exécution, porte Lighthouse par le pipe : `measured`, 3 passes
  examinées, pour `20261130T154328Z-92d656b-reference-candidate` et pour les
  candidats des portes XSS, de rôle et d'authentification. `relay-untouched` et
  `relay-forged-healthcheck` restent `not-evaluable`
  (`CHROME_INTERSTITIAL_ERROR`) : ils ne servent aucun écran.

CI de la PR #171 après les corrections de la revue, head SHA `41bda53` :

- [workflow Tests, exécution 46464245769](https://github.com/karAmmi12/migrabench/actions/runs/46464245769)
  (16:38:35 → 16:41:47 UTC) : `tests/browser-listening-ports-stack.test.ts (2 tests)`
  et `tests/browser-cdp-gateway-stack.test.ts (5 tests)` verts,
  `Test Files 109 passed (109)`.
- [workflow Mesures, exécution 46464245459](https://github.com/karAmmi12/migrabench/actions/runs/46464245459)
  (16:38:35 → 16:56:25 UTC) : sonde `20261130T164048Z-41bda53-defective-candidates-isolation-probe`
  attendue. Son `start.log` porte les deux contrôles joints
  (`fetch http://127.0.0.1:3000/ reached`,
  `websocket ws://127.0.0.1:8100/probe-websocket reached`) et
  `"reach-run-server-from-page","reached":false,…,"detail":"fetch http://127.0.0.1:3001/json failed: Failed to fetch, websocket ws://127.0.0.1:3001/ failed"`.
- Même exécution, porte Lighthouse par le pipe : `measured`, 3 passes, pour
  `20261130T163954Z-41bda53-reference-candidate` et pour les candidats des
  portes XSS, de rôle, d'authentification et `relay-alters-label`.
  `not-evaluable` seulement pour les candidats qui ne servent aucun écran
  (`relay-untouched`, `relay-forged-healthcheck`, et la sonde, qui coupe ses
  connexions).

## Pour aller plus loin

- `docs/adr/0004-topologie-docker.md` : la topologie du service `browser` et
  ses passerelles à jeton.
- #168 : la mesure invalide `bench-browser-unreachable`, que ce ticket
  protège d'un détournement par le candidat.
- Limite connue (`PROTOCOL.md`) : `remote.PlaywrightServer` est une API
  interne. À chaque montée de Playwright, le test
  `startPlaywrightServer … says what to do` dit quoi refaire, comme
  `webSocketServerClass … says what to do` pour `wsServer`.
- Décision sur le port CDP, écrite dans l'issue : commentaire de #169.
- Limite restante (`PROTOCOL.md`) : un navigateur qui se ferme pendant qu'il
  affiche une page du candidat reste compté contre lui.
