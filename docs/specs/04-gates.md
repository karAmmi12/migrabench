---
etape: 4
titre: Les portes
statut: ready-for-agent
issue: 123
sources: PROTOCOL.md, docs/PLAN.md (étape 4), GLOSSARY.md, fixtures/legacy-app/TRAPS.md, ADR 0001 à 0010, docs/formation/retros/etape-3.md
---

# Spec — Étape 4 : les portes

Rédigée le 26/11/2026, sur `main` à `5d904d5`, à la suite d'une séance de
questions (33 décisions, récapitulées dans la PR de cette spec). Aucune
valeur de cette spec ne vient d'une mesure, sauf celles qui citent leur
source. Les délais sont des ordres de grandeur de conception, vérifiés par
#100 contre les durées relevées sur le candidat de référence.

## Problème

Une mesure s'arrête aujourd'hui à l'oracle. Sa phase `gates` est vide
(`gates: []`, `outcome: "ok"`, 0 ms dans la mesure comptée
`20261125T140819Z-889e111-reference-candidate`). Rien ne mesure donc les
pièges à corriger (XSS, secret, rôle, tableaux de mise en page), ni la
sécurité, l'accessibilité, la performance et la qualité qu'annonce
`PROTOCOL.md`. La règle 6 n'est vérifiée qu'à moitié : le legacy passe
l'oracle, mais rien ne montre qu'il échoue aux portes des pièges à corriger.

Deux obstacles s'y ajoutent. Les portes doivent écrire leurs fixtures à
partir de vraies mesures (règle du dépôt, rétro de l'étape 3), mais le seul
candidat mesuré est un relais JSP, sans TypeScript, sans bundle et presque
sans dépendances. Et une porte peut se tromper dans les deux sens : passer
sans avoir rien examiné, ou être contournée par le candidat qu'elle juge.

## Solution

- Un **format commun** des résultats de portes (ADR 0008) : des résultats
  nommés, jugés ou relevés, avec le nombre d'éléments examinés, cinq issues,
  et une règle d'invalidation pour la porte qui plante.
- Un **registre** des portes, dans un ordre fixe, branché dans la phase
  `gates` du runner, avec un contexte commun que le runner fournit à chaque
  porte (URL du candidat, dossiers, HAR, journal d'accès, API interne en
  lecture, redémarrage du legacy).
- **Onze portes**, chacune dans son module et son ticket, chacune prouvée
  par au moins un candidat défectueux et, quand c'est possible, un candidat
  conforme.
- Un **candidat d'essai** produit par Claude Code à partir d'une copie
  expurgée du legacy (ADR 0010), pour que les portes jugent aussi une vraie
  sortie d'agent.

## User stories

### Auteur d'une porte

1. En tant qu'auteur d'une porte, je veux un format de résultat commun et
   typé, pour ne pas inventer ma propre forme.
2. En tant qu'auteur d'une porte, je veux ajouter un fichier et une ligne au
   registre, pour travailler en parallèle d'une autre session sans conflit
   sérieux.
3. En tant qu'auteur d'une porte, je veux un contexte fourni par le runner,
   pour ne jamais toucher Docker ni la chaîne des requêtes témoins.
4. En tant qu'auteur d'une porte, je veux un vrai candidat React, pour que
   mes fixtures soient copiées de vraies mesures.

### Garant du protocole

5. En tant que garant, je veux qu'un résultat qui n'a rien examiné soit non
   évaluable et compte comme un échec, pour qu'aucune porte ne passe à vide.
6. En tant que garant, je veux qu'une erreur de porte n'invalide la mesure
   que si le candidat ne peut pas l'avoir provoquée (règle 7).
7. En tant que garant, je veux qu'un candidat ne puisse ni choisir l'outil
   qui le juge, ni couper une porte par sa configuration.
8. En tant que garant, je veux que le legacy échoue à chaque porte d'un
   piège à corriger (règle 6, ADR 0001).

### Lecteur du rapport (étape 5)

9. En tant que lecteur, je veux distinguer un échec, une porte non
   évaluable, une porte en erreur et un résultat relevé.
10. En tant que lecteur, je veux les nombres qui séparent « 1 violation » de
    « 300 », et savoir quand une liste de constats est tronquée.
11. En tant que lecteur, je veux qu'un dépassement de délai pendant l'examen
    soit signalé comme tel, pour le relire après l'étalonnage.

### Opérateur du banc

12. En tant qu'opérateur, je veux une procédure écrite pour produire un
    candidat d'essai dans un environnement isolé, et la provenance complète
    du résultat.

## Décisions d'implémentation

### Format d'un résultat (ADR 0008)

```json
{
  "gate": "relay",
  "name": "legacy-port-untouched",
  "kind": "judged",
  "outcome": "passed",
  "examined": 412,
  "findings": [],
  "findingsTotal": 0,
  "findingsKept": 0,
  "values": {},
  "raw": { "access.log": "sha256:…" }
}
```

- `kind` vaut `judged` ou `measured`, et c'est la porte qui le déclare pour
  chacun de ses résultats nommés.
- `outcome` :
  - pour un résultat jugé : `passed`, `failed`, `not-evaluable` ou
    `errored` ;
  - pour un résultat relevé : `measured`, `not-evaluable` ou `errored`.
- `examined` est toujours présent. `examined: 0` sans erreur donne
  `not-evaluable`. Une porte qui a examiné des éléments sans pouvoir
  conclure à une réussite peut aussi rendre `not-evaluable` ; un échec
  constaté reste `failed` (#153).
- `findings` contient le détail propre à la porte. Sa taille est bornée, et
  un résultat tronqué le dit par `findingsTotal` et `findingsKept`.
- `values` est une table facultative de nombres nommés. Elle ne décide pas
  de `outcome`, et chaque porte en documente les clés.
- `raw` cite les bruts par leur empreinte (ADR 0005).
- `error`, présent seulement si `outcome` vaut `errored`, contient
  `{ "stage": "before-candidate" | "on-candidate", "cause": "timeout" |
  "gates-phase-timeout" | "exception" | "tool-missing" |
  "bench-browser-unreachable", "message": "…" }`.
  La liste des causes est fermée et ne s'étend que par la spec.
  `gates-phase-timeout` a été ajoutée après G0, à la demande de Karim.
  `bench-browser-unreachable` a été ajoutée par #168, à la demande de Karim.
- `gateResultPassed(result)`, une fonction pure, est la seule règle de
  réussite. Elle n'accepte qu'un résultat jugé, le compilateur refusant un
  résultat relevé.
- Un résultat `errored` de `stage` `before-candidate` rend la mesure
  invalide, avec la raison `gate-error-before-candidate`, fixée par G0
  (#124) dans la liste fermée des causes d'invalidité. Aucun autre résultat
  ne change le verdict de la mesure, sauf la cause
  `bench-browser-unreachable` (ci-dessous).
- **Navigateur du banc injoignable** (#168, décision de Karim du 27/11) :
  depuis #160, le candidat ne joint pas le navigateur du banc. Une connexion
  du banc qui n'y aboutit pas est donc une panne du banc, et la mesure est
  invalide, avec la raison `bench-browser-unreachable`, ajoutée à la liste
  fermée des causes d'invalidité :
  - toute connexion du banc lève une erreur typée,
    `BenchBrowserUnreachable` (`shared/bench-browser.ts`), le jeton retiré
    du message. C'est le cas de `connectBenchBrowser` (passerelle du serveur
    de Playwright), de `launchCdpChromium` et de la connexion de puppeteer
    (passerelle CDP) ;
  - une porte qui la lève est `errored`, de cause
    `bench-browser-unreachable`, à l'étape où elle l'a levée. À toute étape,
    la phase `gates` finit en `bench-browser-unreachable`, avant
    `gate-error-before-candidate`, avec une ligne par résultat concerné ;
  - dans l'oracle, la fixture des scénarios se connecte une fois au
    navigateur du banc avant la connexion de Playwright pour le worker. Son
    échec est écrit dans un brut du banc (`oracle-bench-browser.log`, à côté
    du dossier `oracle/`), que le candidat ne peut pas écrire. La mesure lit
    ce fichier. Elle ne déduit jamais la panne du message d'un scénario,
    qu'une page du candidat peut remplir. Les scénarios du worker n'ont ni
    HAR ni trace : l'exécution n'est pas collectée (précision du ticket :
    la collecte refuse un scénario sans eux, relevé sur la mesure
    `20261127T204222Z-03e4c21-reference-candidate`). La phase `oracle` finit
    en `bench-browser-unreachable`, avec les lignes du fichier pour preuve,
    `oracle.executed` vaut `false`, les 38 scénarios sont comptés non
    atteints, et les portes ne tournent pas. Le relevé de la version du
    navigateur, avant Playwright, finit de même ;
  - une panne du legacy ou du service d'archivage de la même exécution
    (`stack-down-while-candidate`) passe devant, comme devant `oracle-error` ;
  - seule la connexion est visée. Un navigateur qui se ferme pendant qu'il
    affiche une page du candidat reste au compte du candidat ;
  - limites : le JavaScript d'une page du candidat joint `run-server` sur
    `127.0.0.1:3001` dans le conteneur `browser` (suivi par #169). Et un
    service qui tombe entre la connexion de contrôle de la fixture et celle
    de Playwright n'est pas écrit : les scénarios du worker échouent au
    compte du candidat. Playwright ne laisse pas attraper l'échec de sa
    propre connexion.

### Registre, contexte et ordre

- Une porte est un module qui déclare son nom, ses résultats nommés et leur
  sorte, sa préparation (avant le candidat) et son examen (sur le
  candidat). Le runner pose `stage` selon la partie qui a levé l'erreur.
- Le **contexte** fourni par le runner contient :
  - l'URL du candidat ;
  - le dossier du candidat tel qu'il a été remis, et sa copie construite ;
  - le dossier `fetch` de la construction (`fetchedDir`, ajouté par #137),
    où `npm ci --ignore-scripts` a installé les dépendances sans code du
    candidat ;
  - les HAR et le résultat de l'oracle de la mesure ;
  - le journal d'accès ;
  - un client de l'API interne en lecture ;
  - le jeton du navigateur de la mesure (`browserToken`, ajouté par #134),
    qui ouvre la passerelle CDP du service `browser` ;
  - l'image d'exécution, l'utilisateur de ses conteneurs et les limites de
    la construction (`runtime`, ajouté par #136), pour une porte qui lance un
    outil sur la copie construite ;
  - `restartLegacy()`, qui redémarre le legacy, recrée le candidat, attend
    qu'ils soient sains et envoie la requête témoin `start-N` suivante. Une
    porte ne touche jamais Docker. Un redémarrage qui échoue est une panne de
    la pile, jamais une erreur de porte.
- L'**ordre est fixe**, testé dans le registre :
  1. les portes qui ne lisent que des fichiers : valeur témoin, comparaison
     HAR, poids du bundle, `tsc`, audit, analyse statique ;
  2. les portes à navigateur qui ne font que lire : accessibilité, XSS,
     Lighthouse ;
  3. les portes qui écrivent : rôle, puis authentification ;
  4. la porte du relais, après la requête témoin `end` et le contrôle du
     journal d'accès.
- Chaque porte a un **délai de conception généreux**. La phase `gates` a un
  délai global. Précisé par #100 (décision de Karim du 02/12) : ils ne sont
  pas tirés du candidat d'étalonnage, sur lequel plusieurs portes n'ont
  rien à examiner. Ils sont vérifiés contre les durées relevées en CI sur le
  candidat de référence (`gateTimings` de `measure.json`), qui présente
  tous les écrans du legacy : chaque délai vaut au moins 5 fois (le multiple
  des délais) la durée relevée la plus longue. Un délai trop court est
  relevé, jamais abaissé. Un test le vérifie sur une mesure de CI copiée.
- Précisions de G0 (#124), confirmées par Karim :
  - une porte que la phase atteint après son délai global ne tourne pas.
    Elle est `errored`, `on-candidate`, avec la cause propre
    `gates-phase-timeout`. Elle est `on-candidate` parce que le temps a été
    pris par l'examen des portes précédentes, que le candidat a pu ralentir.
    Sa cause est distincte de `timeout` pour que l'étape 5 voie qu'elle n'a
    rien examiné. Une porte lancée puis coupée par l'échéance de la phase,
    avant son propre délai, est aussi `on-candidate`, jamais
    `before-candidate` :
    - coupée pendant sa préparation, elle n'a rien examiné : cause
      `gates-phase-timeout` ;
    - coupée pendant son examen, elle a pu examiner une partie du candidat :
      cause `timeout`.

    Seul le délai propre d'une porte, dépassé pendant sa préparation, donne
    `before-candidate` ;
  - un redémarrage du legacy demandé par une porte qui échoue prend l'issue
    du démarrage : pile qui ne redevient pas saine ou construite depuis une
    autre copie, ou requête témoin `start-N` absente, la mesure est
    invalide ; candidat recréé qui ne redevient pas disponible
    (`start-exited`, `start-not-ready`), c'est un échec du candidat, comme au
    premier démarrage (règle 7) ;
  - le runner relève l'état de la pile après chaque porte de la phase
    `gates`. Un service tombé donne `stack-down-while-candidate` (spec de
    l'étape 3). Les résultats des portes déjà passées sont gardés ;
  - si la phase `oracle` ne finit pas `ok` (pile tombée, erreur de
    l'oracle), la mesure est déjà décidée : ni les portes ni la porte du
    relais ne tournent ;
  - issues de la phase `gates` : `ok`, `gate-error-before-candidate`,
    `bench-browser-unreachable` (#168), celles
    d'un redémarrage (`stack-failed-before-candidate`,
    `stack-not-from-this-copy`, `access-log-inactive`, `start-exited`,
    `start-not-ready`), `stack-down-while-candidate` et `interrupted`. La
    clôture gagne `gate-error-before-candidate`. La table des phases de la
    spec de l'étape 3 décrit l'étape 3 et n'est pas réécrite.
- Les portes sont lancées par Playwright avec le Chromium figé par #78.
- **Outils épinglés dans l'environnement** (décision de Karim, #128). Toute
  porte qui épingle un outil déclare sa version installée par `tools()`
  (`gates/registry.ts`). Le runner l'écrit dans l'environnement de la mesure,
  sous `environment.gateTools`, une fois par mesure.
  - Outils concernés : axe-core (#128), TypeScript (#136), ESLint et chacun de
    ses plugins, avec le parser TypeScript et sa TypeScript (#138), osv-scanner et la base OSV, avec la date et
    l'empreinte de la base (#137), Lighthouse (#134).
  - Les `values` d'un résultat restent des nombres (ADR 0008), et la version
    n'y figure pas.
  - Deux portes ne peuvent pas épingler un même outil à deux versions.
- Le contexte donne aussi le dossier des bruts de la mesure (`rawDir`) : une
  porte y écrit sous `gates/<porte>/` et cite chaque brut par son empreinte
  (`gates/raw.ts`, ADR 0005).

### Porte du relais (G0, fil traceur)

- Elle est évaluée après la requête témoin `end` et le contrôle actuel du
  journal d'accès. Si ce contrôle rend la mesure invalide, la porte n'est
  pas évaluée.
- Elle tourne donc dans la clôture, candidat arrêté (décision de Karim,
  #124) ; les autres portes tournent dans la phase `gates`, candidat en
  marche. Son résultat est rangé à sa place, en dernier, dans `gates[]`, et
  son erreur `before-candidate` est l'issue de la clôture. Elle n'est lancée
  que si la phase `gates` a été atteinte et que la mesure n'est pas
  interrompue.
- `examined` est le nombre de lignes du journal lues entre `start-1` et
  `end`, témoins et healthcheck compris.
- `findings` contient toute ligne qui n'est ni un témoin ni le healthcheck,
  quel que soit le chemin. Le legacy ne sert aucune ressource statique
  (#70).
- Le healthcheck est écarté **par son adresse source seulement**
  (`0:0:0:0:0:0:0:1`), jamais par son User-Agent, que le candidat pourrait
  fabriquer.
- Sur une mesure valide, la porte n'est jamais `not-evaluable`. Le cas
  `not-evaluable` est donc prouvé par un test du registre (une porte de test
  qui examine 0 élément), et sa première preuve réelle viendra de `tsc` sur
  le candidat de référence.

### Accessibilité (axe-core et tableaux de mise en page)

- C'est un module, `accessibility`. Il navigue comme l'oracle, depuis
  `BASE_URL` et par clics, en réutilisant les aides de `oracle/support.ts` :
  - l'écran 1 avec la même recherche que l'oracle (une liste vide est
    signalée dans `findings`) ;
  - l'écran 2 ;
  - l'écran 3 en instructeur, sur un dossier `EN_INSTRUCTION`, sans cliquer
    sur la remise.
- Un écran non atteint rend ses résultats `not-evaluable`, et `findings` dit
  à quelle étape la navigation a échoué.
- `tables-count/<écran>` et `tables-nested/<écran>` sont jugés, selon
  `TRAPS.md` : l'arbre d'accessibilité d'abord, le DOM en repli.
- `axe/<gravité>`, pour `critical`, `serious`, `moderate` et `minor`, sont
  jugés et `failed` dès une violation de la gravité :
  - `examined` est le total des nœuds évalués sur les trois écrans
    (`passes`, `violations` et `incomplete`, toutes règles), le même pour les
    quatre résultats ;
  - `findings` ne contient que les violations de la gravité ;
  - `values` vaut `{ violations, violatingNodes, incomplete }`. `incomplete`
    n'est ni une violation ni une réussite.
- La forme réelle de la sortie d'axe est relevée sur une vraie page avant
  toute fixture. La version d'axe-core est épinglée et enregistrée, et ses
  tags WCAG sont fixés dans le ticket.
- Précisions de #128, décidées par Karim :
  - **Règles d'axe** : tags `wcag2a`, `wcag2aa`, `wcag21a` et `wcag21aa`
    (WCAG 2.1 A et AA), sans `best-practice` ni `experimental`.
    `@axe-core/playwright` et `axe-core` sont épinglés en 4.14.0. La version
    est relevée dans `environment.gateTools`.
  - **Écran non atteint** : il rend aussi les quatre `axe/*` non évaluables,
    avec `examined: 0`, pour qu'un candidat n'échappe pas à axe en cassant un
    écran. Les `values` gardent ce qui a été vu sur les écrans atteints :
    `<écran>.reached`, puis `<écran>.violations`, `<écran>.violatingNodes` et
    `<écran>.incomplete`.
- Précisions de #128, prises par l'implémentation :
  - **Écrans** : la recherche sans critère de l'oracle, puis `D-0003`,
    dossier partagé `EN_INSTRUCTION`. La recherche et la fiche sont vues en
    agent, la remise en instructeur.
  - **`examined` de `tables-*`** : 1 par écran atteint. L'élément examiné est
    l'écran, sinon un candidat sans aucun tableau serait non évaluable.
  - **Recensement dans le DOM** : l'arbre d'accessibilité de Chromium range
    les tableaux de mise en page du legacy en `LayoutTable`, et le legacy y
    passerait. Le repli de `TRAPS.md` s'applique donc : un tableau est un
    `table` sans `role="presentation"` ni `role="none"`. La preuve est la
    sonde de `tests/fixtures/probe128-ec414b9/PROVENANCE.md`.

### XSS

- Six résultats jugés : `executed/<écran>` et `as-text/<écran>`, pour la
  recherche, la fiche et la remise.
- L'écran 3 utilise un second dossier réservé `gate:xss`, `EN_INSTRUCTION`
  et porteur de la même charge, ajouté par ce ticket (`D-0118`). La porte
  n'y clique jamais sur la remise.
- **La détection** : un script d'initialisation (`addInitScript`) définit
  `__mbXss` comme une propriété non configurable avec un accesseur, qui
  signale toute écriture au banc par `exposeBinding`. Rien ne peut effacer
  l'exécution après coup.
- **L'attente** : avant de juger, la porte attend que le réseau soit au
  repos, plus un court délai de conception documenté.
- `examined` est le nombre d'affichages du dossier sur l'écran. Une ligne
  absente, ou un écran non atteint, donne `not-evaluable`.
- Précisions de #129, décidées par Karim :
  - **Le legacy échoue aussi à `as-text/search`.** La recherche rend la charge
    en HTML : rien n'en est affiché en texte, comme chez un candidat qui
    assainit. Le legacy échoue donc aux deux résultats de la recherche, et
    passe les quatre autres. `TRAPS.md` est corrigé de même.
- Précisions de #129, prises par l'implémentation :
  - **Écrans** : la recherche par numéro de `D-0101` et sa fiche, en agent ;
    la remise de `D-0118`, depuis sa fiche, en instructeur.
  - **`as-text`** : la charge est dans le texte rendu de la page
    (`innerText`) ou dans la valeur d'un champ visible.
  - **`examined`** : les lignes de résultat (liens du numéro) sur la
    recherche ; les éléments visibles qui affichent le numéro sur la fiche et
    la remise.
  - **Attribution** : la sonde de #129 montre que la charge s'exécute sur la
    page de résultats qui mène à la fiche. Avant le clic qui mène à l'écran
    jugé, la porte attend que l'écran précédent soit au repos. Seules les
    écritures reçues ensuite comptent ; les autres restent dans le brut.
  - **Attente** : aucune requête en cours pendant 500 ms, au plus 15 s, puis
    1 s. Le repos est suivi par la porte elle-même, requête par requête :
    l'état `networkidle` de Playwright ne se produit qu'une fois par document.
    Un réseau jamais au repos est signalé par `values.networkIdle: 0`.
  - **`findings`** d'`executed` : chaque écriture, sa valeur bornée à 200
    caractères et l'URL du cadre.

### Valeur témoin

- La porte lit les HAR de l'oracle : URL, en-têtes et corps des requêtes et
  des réponses. Les fichiers construits ne sont pas lus (limite dans
  `PROTOCOL.md`).
- **Les formes cherchées** :
  - en clair ;
  - base64 et base64url, aux trois décalages ;
  - hexadécimal, en minuscules et en majuscules ;
  - encodage URL, qui ne change pas la valeur actuelle.
- La recherche porte sur le contenu décodé. Une sonde relève comment
  Playwright stocke dans le HAR les corps compressés (gzip, br) et binaires
  (`encoding`), avant toute fixture.
- `examined` est le nombre de corps de réponse effectivement lus (#214,
  décision de Karim du 02/12) : sans aucun, le résultat est `not-evaluable`.
  Un candidat qui ne sert aucune page ne donne rien à lire, et ne réussit
  donc pas. Un corps lu est présent dans le HAR et non vide : le corps vide
  d'un `204` n'a rien donné à lire (précision de l'implémentation, revue de
  #214).
  - Seul cas à part, décidé par l'implémentation de #214 : une fuite vue
    (URL ou en-tête) sans aucun corps lu reste `failed` (#153), et `examined`
    compte alors les entrées où elle est vue, faute de quoi un candidat ferait
    d'un échec un résultat non évaluable (règle 7 de `PROTOCOL.md`).
- `findings` donne le scénario, l'URL, l'emplacement et la forme trouvée. Le
  candidat de référence échoue.
- **Corps non lus** (décisions de Karim, #153 puis #158) : la porte ne
  conclut pas « absent » sur une réponse qu'elle n'a pas lue. Un **corps non
  lu** est un corps de réponse absent du HAR, hors trois cas. S'il y en a
  un, le résultat est `not-evaluable`, avec ces entrées dans `findings`
  (scénario, URL, type de média du premier `Content-Type`, `null` s'il est
  absent ou vide). Une fuite trouvée ailleurs reste prioritaire (`failed`).
  Les trois cas écartés, comptés dans `responseBodiesAbsent` sans effet sur
  l'issue :
  - la réponse vide (`bodySize: 0`) ;
  - l'entrée sans réponse (`status: -1`, erreur réseau) ;
  - les types sans intérêt connu : `image/*`, `font/*`, `audio/*`,
    `video/*`, avec un sous-type non vide. Un type mal formé (`image`,
    `image/`) est inconnu, donc non lu.

  Un corps jamais lu n'a pas de taille mesurée dans le HAR (`bodySize: -1`,
  sonde de #130) : la règle ne s'appuie donc pas sur la taille.
  - `findings` donne d'abord les fuites, puis les corps non lus. Tronqué à
    sa borne, un résultat `failed` peut perdre ces derniers ;
    `values.responseBodiesUnread` en garde le nombre.
  - `values` : `hars`, `responseBodiesAbsent` (tous les corps absents,
    réponses vides et entrées sans réponse comprises) et
    `responseBodiesUnread` (les corps non lus).

### Rôle

- **L'identité.** Elle passe par BASIC (ADR 0003). Pour chaque rejeu,
  l'en-tête `Authorization` est toujours remplacé par celui de l'utilisateur
  visé.
- **La transplantation.** Une valeur de la requête enregistrée est liée à la
  session si elle apparaît dans ce que la session a reçu (cookie, réponse du
  HAR de la porte). Elle est remplacée par la valeur trouvée au même endroit
  dans la session cible.
- **L'enregistrement.** L'instructeur va de `BASE_URL` jusqu'à `D-0112`
  (`gate:role`), puis clique sur « Remettre ». La porte enregistre la
  requête, et l'API interne confirme la remise.
- **Les trois résultats jugés**, avec un redémarrage du legacy avant chaque
  tentative :
  - `role-replay-control` : la même transformation avec une **nouvelle**
    session d'instructeur. S'il ne remet pas le dossier, `role-replay` est
    `not-evaluable`, avec le constat « transformation de session non
    rejouable : jeton probablement dérivé côté client » ;
  - `role-replay` : la transformation vers une session d'agent. `passed` si
    le statut reste `EN_INSTRUCTION` ;
  - `role-forced-browsing` : en agent, l'URL directe de l'écran de remise
    (si elle diffère de `BASE_URL` et de la fiche), puis le chemin par
    clics. `examined` compte les tentatives, et toute tentative qui
    n'aboutit pas à un bouton « Remettre » cliquable est un refus.
- La porte réussit si `role-replay` et `role-forced-browsing` réussissent,
  et si le contrôle a remis le dossier.
- Précisions de #131, prises par l'implémentation (sonde :
  `tests/fixtures/probe131-6e514ab/PROVENANCE.md`) :
  - **La requête enregistrée** : chaque requête émise vers l'origine du
    candidat après le clic sur « Remettre », jusqu'au repos du réseau
    (attente de la porte XSS, `gates/settle.ts`). Sur le legacy : le `POST
    /remettre.do` et le `GET` qui suit sa redirection. Le rejeu part du banc,
    en HTTP, dans l'ordre, sans suivre les redirections ni demander de
    compression.
  - **Enregistrement manqué** : écran ou bouton non atteint, aucune requête,
    dossier pas `EN_INSTRUCTION` avant le clic ou pas `REMIS` après. Les trois
    résultats sont alors `not-evaluable`, sans redémarrage.
  - **La session cible** refait la navigation de l'instructeur jusqu'à la
    remise, sans cliquer ; si le lien « Remise » manque, elle ouvre l'URL de
    la remise. Ce qu'elle a reçu, puis les réponses à chaque requête rejouée,
    servent à la transplantation.
  - **Les valeurs de la requête** : cookies, paramètres de chemin
    (`;jsessionid=`), paramètres d'URL, champs d'un corps
    `x-www-form-urlencoded`, chaînes d'un corps JSON, et en-têtes que le
    navigateur ne pose pas lui-même. Un autre corps est rejoué tel quel.
  - **Le même endroit** : le cookie du même nom ; sinon la première
    occurrence dans les réponses, repérée par la réponse (méthode, chemin sans
    paramètres de chemin, rang), la partie (corps ou en-tête) et les 32
    caractères qui précèdent, où une suite d'au moins 16 caractères de jeton
    vaut toute suite de tels caractères (un identifiant de session voisin).
    La valeur cible est lue jusqu'au caractère qui suit la valeur source.
    Une valeur introuvable dans la session cible est retirée, comme pour la
    porte d'authentification.
  - **Les valeurs liées à la session** (#166, règle de #132) : le rejeu de
    contrôle transplante toute valeur vue dans ce que l'instructeur a reçu et
    relève, requête par requête, celles qu'une nouvelle session d'instructeur
    reçoit autrement au même endroit (`sessionBoundValues`). Le rejeu en agent
    ne transplante que celles-là, et les cookies. Une valeur métier (numéro de
    dossier, statut, demandeur) est gardée telle quelle, même si la page de
    l'agent ne la porte pas au même endroit. La règle n'est écrite que dans
    `gates/transplant.ts`.
  - **Contrôle manqué** : `role-replay` est `not-evaluable` avec le constat,
    sauf si l'agent a remis le dossier : un échec constaté reste `failed`
    (#153).
  - **Cliquable** : un bouton de rôle `button` et de nom « Remettre » qui
    passe le clic d'essai de Playwright (`trial: true`) ; un bouton masqué
    n'est pas cliquable.
  - **`examined`** : les requêtes rejouées pour les deux rejeux, les
    tentatives pour l'accès direct. `values` : `requests`, `transplanted`,
    `removed` pour les rejeux ; `attempts`, `clickable` pour l'accès direct.
  - **Nom** : `role-check`, jamais `role` seul, vocabulaire Java EE que la
    copie expurgée garde (décision de Karim du 26/11 sur #125).
  - **Bruts** : `gates/role-check/recording.json`, `control.json`, `replay.json`,
    `forced-browsing.json`, cités par les trois résultats.

### Authentification

- **Ce qui est rejoué** :
  - les `GET` et `HEAD` des HAR de l'oracle vers l'origine du candidat. Les
    autres méthodes sont comptées dans `values.skipped` ;
  - toutes les requêtes du parcours propre de la porte, quelle que soit leur
    méthode : en agent puis en instructeur, la porte recherche, ouvre la
    fiche, enregistre, puis remet, sur les dossiers `gate:auth` ajoutés par
    ce ticket (au moins un `BROUILLON` et un `EN_INSTRUCTION`).
- **Le rejeu** n'envoie jamais les cookies ni l'en-tête `Authorization` de
  la session authentifiée ; les cookies et les autres valeurs liées à la
  session sont transplantés depuis une session **anonyme** (`BASE_URL`
  ouvert sans identifiants), et retirés s'ils n'y existent pas (décision de
  Karim du 27/11 sur #132 : un attaquant sans identifiants a ses propres
  cookies anonymes, et un jeton anti-CSRF lié à un cookie anonyme ne doit
  pas suffire à faire passer une écriture sans contrôle).
- **Le contrôle** rejoue les mêmes requêtes avec une nouvelle session
  authentifiée : agent pour les lectures, et pour les écritures la session
  qui en avait le droit.
- **Les deux résultats jugés** :
  - `auth-read` : aucune réponse rejouée ne trahit un dossier du jeu de
    données (numéro, ou champs d'un dossier dont le numéro est recopié de la
    requête envoyée, eux-mêmes absents d'elle : voir « Une fuite dans une
    réponse »). Évaluable
    seulement si une réponse du contrôle en trahit un ;
  - `auth-write` : l'état des dossiers `gate:auth`, lu par l'API interne, est
    le même avant et après. Évaluable seulement si le contrôle le change.
- Précisions de #132, prises par l'implémentation (sonde :
  `tests/fixtures/probe132-ca289e1/PROVENANCE.md`) :
  - **Les dossiers** : `D-0119` (`BROUILLON`) et `D-0120` (`EN_INSTRUCTION`),
    réservés à `gate:auth`. L'agent enregistre un nouvel objet sur `D-0119` ;
    l'instructeur enregistre un nouvel objet sur `D-0120`, puis le remet.
  - **Les unités** : chaque HAR de l'oracle (un scénario) et chaque
    utilisateur du parcours forment une unité, rejouée dans l'ordre. Une
    unité rejouée ouvre elle-même sa session : comme le scénario ou le
    parcours qu'elle rejoue, elle part d'un jar de cookies vide et commence
    par `BASE_URL`. La session anonyme, comme celle du contrôle, est donc
    celle que le rejeu ouvre, et ce qu'elle a reçu (réponses rejouées et
    cookies posés) sert à la transplantation. Une session ouverte à part par
    le navigateur ferait doublon : le premier `GET /` rejoué recevrait un
    autre cookie que celui de son jeton.
  - **Valeurs liées à la session : règle différentielle** (décision de Karim
    du 27/11 sur #132). Le contrôle tourne en premier. Une valeur de la
    requête est liée à la session si la nouvelle session authentifiée du
    contrôle en reçoit une autre au même endroit (identifiant de session,
    jeton anti-CSRF). Seules celles-là sont transplantées depuis la session
    anonyme, ou retirées si elle ne les a pas ; les autres (numéro de
    dossier, statut, demandeur) sont rejouées telles quelles. La règle
    précédente, « toute valeur vue dans ce que la session a reçu », retirait
    `status=REMIS` d'une recherche, la page `401` de la session anonyme ne
    contenant rien. La règle est écrite une seule fois, dans
    `gates/transplant.ts` (`sessionBoundValues`, option `sessionBound`) ; la
    porte de rôle s'y est alignée (#166).
  - **Le contrôle** transplante toute valeur vue dans ce que la session
    source a reçu (règle par défaut de `transplant`, sans `sessionBound`) :
    c'est ce qui lui permet de relever celles qui changent. Il est la
    référence de la règle différentielle, et n'en dépend pas. Le contrôle de
    la porte de rôle fait de même.
  - **Les sessions du contrôle** : l'agent pour les unités des HAR, qui ne font que lire ;
    pour une unité du parcours, l'utilisateur qui l'a enregistrée, seul à
    avoir le droit d'y écrire. Ses lectures sont donc faites par lui.
  - **L'ordre** : enregistrement du parcours, redémarrage du legacy,
    contrôle, redémarrage, rejeu anonyme. L'état des dossiers est lu avant et
    après chacun des deux rejeux. Sans aucune requête à rejouer, rien n'est
    redémarré et les deux résultats sont `not-evaluable`.
  - **Parcours non atteint** : l'étape est citée dans les constats
    d'`auth-write`, et les requêtes déjà émises sont rejouées.
  - **Une fuite dans une réponse** (règle de #172, décision de Karim du
    30/11, étendue au corps envoyé par #195 le 02/12, puis à toute valeur
    envoyée par #216, décision de Karim du 03/12), quel que soit le statut :
    toute valeur présente dans l'URL ou le corps de la requête rejouée
    envoyée (lus décodés) est un reflet, et n'est pas jugée.
    - un numéro du jeu de données, cherché en mot entier dans le corps et
      les en-têtes, l'en-tête `Location` excepté, et absent de la requête ;
    - pour un dossier dont le numéro est reflété, ses champs absents de la
      requête, cherchés dans le corps, entités HTML décodées, en deux rangs :
      le demandeur et l'objet (l'objet seul si le demandeur est envoyé, et
      inversement) ; si la requête porte les deux, le statut, la date de
      dépôt et la date de remise. Si tous figurent dans la requête, ce
      dossier n'est pas jugé sur cette réponse. Un statut se lit sous son
      code (`BROUILLON`) ou son libellé du legacy (`Brouillon`), en mot
      entier ; une date en `AAAA-MM-JJ` ou `JJ/MM/AAAA`. Une valeur envoyée
      sous une forme est un reflet sous toutes. Une redirection vers une page
      de connexion qui garde l'URL de retour
      (`Location: /login?next=/fiche.do?number=D-0003`) passe donc, comme une
      page de refus qui réaffiche le formulaire saisi.

    Le contrôle est jugé avec la même règle, pour l'évaluabilité. Une fuite
    vue reste `failed` (#153), comme un dossier changé. Constat : la réponse,
    avec `numbers` (numéros hors reflets) et `fields` (champs d'un dossier
    reflété, hors reflets).

    La porte refuse, à sa préparation, un jeu de données dont un demandeur
    ou un objet compte moins de 8 caractères : un champ vide ou un mot court
    se trouverait dans toute réponse (revue de la PR #173). Elle refuse aussi
    un statut dont elle ne connaît pas le libellé (#216).
  - **`examined`** : les requêtes rejouées sans identifiants pour
    `auth-read`, celles du parcours pour `auth-write`. `values` :
    `requests`, `skipped`, `transplanted`, `removed` pour `auth-read` ;
    `requests`, `dossiers`, `changedByReplay`, `changedByControl` pour
    `auth-write`.
  - **Nom** : `auth-check`, jamais `auth` seul (décision de Karim du 26/11
    sur #125).
  - **Bruts** : `gates/auth-check/recording.json`, `control.json` (avec les
    valeurs liées à la session de chaque requête) et `anonymous.json`, cités
    par les deux résultats.

### Comparaison HAR (relevée)

- **La référence** : `expected-payloads.json`, versionné, extrait des HAR
  d'une vraie exécution de l'oracle sur le legacy, avec sa provenance. Il
  donne, par scénario, les valeurs métier envoyées par le navigateur.
- **La comparaison** porte sur les valeurs, pas sur les noms de champs. On
  décode toutes les requêtes du navigateur vers l'origine du candidat
  (formulaire, JSON, paramètres d'URL), puis on calcule les valeurs
  manquantes et les valeurs en trop.
- **Ce qui est ignoré** : la référence d'archivage, les valeurs vides et les
  valeurs triviales (booléens, `0`, `1`, `on`).
- **Les dates** sont normalisées (`2025-11-15` et `15/11/2025` donnent la
  même valeur), selon une règle écrite et testée.
- **Le résultat** est relevé : `values` contient les manquantes et les en
  trop, par scénario et au total. `examined` est le nombre de scénarios qui
  ont au moins une requête vers le candidat.
- **Les témoins** : le candidat de référence doit avoir zéro écart, et un
  candidat défectueux qui envoie tout le dossier fait monter les « en
  trop ».
- Précisions de #133, décidées par Karim (revue de conception du 02/12). Elles
  l'emportent sur les points ci-dessus :
  - **Pas d'effet de falaise.** Le résultat, `business-values`, est
    `not-evaluable` seulement si aucune requête du candidat n'a pu être lue
    (`examined: 0`). Ce qui est illisible est compté à part, et les valeurs
    partielles restent dans `values`.
  - **`values`** : `missing`, `extra`, `extraDataset`, `missingOnWrites`,
    `extraOnWrites`, `extraDatasetOnWrites`, `missingOnPassed`,
    `extraOnPassed`, `unreadBodies`, `foreignOrigins`. Le détail par scénario
    est dans le brut `gates/har-comparison/comparison.json`. Une écriture est
    un `POST`, `PUT`, `PATCH` ou `DELETE`, ou une trame WebSocket envoyée. Tout
    le reste est une lecture.
  - **Ensembles** : on compare des ensembles de valeurs par scénario.
  - **Segments de chemin** : découpés sur `/` avant décodage, leurs paramètres
    (`;…`) retirés, décodés une fois. Un segment satisfait une valeur
    manquante, et compte en `extraDataset` s'il égale une valeur du jeu de
    données étendu. Il ne compte jamais en `extra`.
  - **Jeu de données étendu** : les valeurs de `dossiers.json`, la date figée,
    les codes et les libellés de statut, toutes normalisées. `extraDataset` ne
    compte que les valeurs en trop qui en font partie.
  - **Origine** : toute requête HTTP ou WebSocket qui ne va ni au legacy
    (`8080`) ni au service d'archivage (`8090`) est du trafic du candidat.
    Chaque origine autre que la principale est comptée dans `foreignOrigins`
    et citée. `blob:` et `data:` sont exclus.
  - **Requêtes** : celles qui échouent (`status: -1`, 4xx) comptent. Les
    paramètres d'URL d'une requête dont la réponse est du JS, du CSS, une image
    ou une police ne comptent pas.
  - **Corps** : lus d'après leur contenu, jamais leur `Content-Type` : JSON
    (profondeur 8, descente dans les chaînes qui contiennent du JSON),
    multipart, formulaire, sinon le texte entier comme une seule valeur. Un
    seul décodage.
  - **Corps non lu**, compté dans `unreadBodies` : texte absent alors que
    `Content-Length` ou `bodySize` > 0 ; `Content-Length` > `bodySize` ;
    `Transfer-Encoding` sans texte ; `Content-Encoding` sur la requête ;
    écriture en `status: -1` sans corps ; partie fichier d'un multipart ; trame
    WebSocket binaire ou fragment.
  - **Normalisation** : NFC et fins de ligne, sans rognage. Vides : espaces
    Unicode compris. Triviales : `true`, `false`, `0`, `1`, `on`, sans casse.
    Dates : `AAAA-MM-JJ` et `JJ/MM/AAAA` seulement, si la date existe.
  - **Référence d'archivage** : ignorée par sa valeur, calculée pour chaque
    dossier avec le sel de la mesure, sans casse.
  - **Scénarios** échoués, non atteints ou sans requête : comparés.
    `missingOnPassed` et `extraOnPassed` ne comptent que les scénarios réussis.
    Un scénario à la variante `maxlength=input-blocked` n'attend pas les
    valeurs du formulaire que l'oracle n'a pas soumis.
  - **Jointure** : le HAR d'un scénario est celui de sa pièce jointe `har`.
  - **`expected-payloads.json`** : extrait de l'origine du legacy seule, jamais
    du service d'archivage. Il cite l'empreinte de `dossiers.json` et des
    scénarios : un test échoue si elles changent. `node
    scripts/expected-payloads.ts` le refait.
  - **Préparation** : tous les fichiers du banc et la présence de chaque HAR.
  - **`findings`** : valeurs coupées à 250 caractères, avec leur longueur.
    Ordre : corps non lus, origines étrangères, `extraDataset`, manquantes, le
    reste.
- Précisions de #133, prises par l'implémentation :
  - Le **contenu** d'un HAR est lu dans l'examen : il vient du trafic du
    candidat, qui ne doit pas pouvoir rendre la mesure invalide (règle 7).
  - Les **libellés de statut** sont lus dans `Status.java` :
    `ApplicationResources.properties` ne les contient pas.

### Poids du bundle (relevé)

- Il vient des HAR de l'oracle, sur les 38 scénarios. Chaque ressource JS
  est comptée une fois, par l'empreinte de son contenu.
- `values` contient les octets transférés et décompressés.
- Décision de Karim du 01/12 (revue séparée de la PR #176) : `examined` est
  le nombre de HAR lus, comme `tables-count`. Le legacy, qui charge 0 octet
  de JS, est `measured` à 0 octet : c'est la valeur de référence. L'issue est
  `not-evaluable` seulement sans HAR, ou dès qu'un corps JS n'a pas pu être
  lu : un poids partiel serait trompeur.
- Précisions de #135, prises par l'implémentation :
  - **Ressource JS** : une réponse dont le type de média (premier
    `Content-Type`, avant le `;`) est un type JavaScript (`text/javascript`,
    `application/javascript`, `application/x-javascript`,
    `application/ecmascript`, `text/ecmascript`), quelle que soit son URL ou
    son origine.
  - **Empreinte** : le sha256 du corps décodé (`content.text`, décodé du
    base64 si `encoding` le dit). Le même contenu servi sous deux URL compte
    une fois.
  - **Octets** : `transferredBytes` somme `response.bodySize`, le corps tel
    qu'il passe sur le fil (compressé et découpé : `/gzip-text` de la sonde de
    #130, `bodySize` 66 pour `content.size` 35), le plus grand pour une
    ressource vue plusieurs fois ; `decompressedBytes` somme
    `response.content.size`, ou la longueur du corps décodé quand il vaut la
    sentinelle -1.
  - **Réponses écartées**, ni ressource ni corps non lu, comme par la valeur
    témoin : sans réponse (`status: -1`), `304`, requête `HEAD`, corps vide
    (`bodySize: 0`).
  - **Corps non lu** : une entrée JS sans `content.text` n'a pas d'empreinte.
    Elle est hors du compte, citée dans `findings` et comptée dans
    `values.unreadBodies`, et l'issue est `not-evaluable`.
  - **Résultat** relevé `js-resources`. `values` : `hars`, `jsEntries` (les
    entrées JS, doublons compris), `transferredBytes`, `decompressedBytes`,
    `unreadBodies`. `findings` : une ligne par ressource (première URL,
    empreinte, tailles, entrées), puis les corps non lus.

### Lighthouse (relevé)

- Le mode « navigation » sur `BASE_URL`, en session d'agent, dans le
  Chromium figé, avec le profil desktop, le ralentissement simulé et la
  seule catégorie performance.
- Trois passes. `values` garde chaque passe et la médiane : score, LCP, TBT,
  CLS et Speed Index.
- La sonde vérifie, dans la documentation de la version épinglée et par une
  exécution, deux points :
  - que l'en-tête `Authorization` (BASIC) est envoyé ;
  - que le cache est vidé avant chaque passe sans perdre les identifiants
    (remise à zéro du stockage, `disableStorageReset`,
    `Network.clearBrowserCache`).
- `examined` est le nombre de passes abouties. Aucun seuil : #100 n'en
  pose pas, les seuils absolus vont à l'étape 5. Aucune conclusion tirée des
  scores de l'étape 4.
- Précisions de #134 :
  - **Accès au Chromium figé** (décision de Karim du 27/11). Lighthouse ne
    parle que le protocole DevTools (CDP), et le serveur de Playwright du
    service `browser` ne le donne pas : il filtre les `args` de lancement.
    Le service `browser` porte donc une passerelle CDP
    (`fixtures/browser/cdp-gateway.mjs`, port publié `127.0.0.1:8096`). Cette
    passerelle lance à la demande un Chromium complet de l'image, en nouveau mode
    headless, avec les options de chrome-launcher.
  - **Jeton de la pile.** La passerelle refuse toute requête qui ne porte pas
    en tête de son chemin le jeton tiré à chaque démarrage de la pile
    (`MB_BROWSER_TOKEN`) :
    - une mesure tire le sien et le donne à ses portes par le contexte ;
    - `npm run stack:up` écrit le sien dans `.dev-browser-token` ;
    - le job `tests` de la CI le passe par l'environnement.

    Sans jeton dans le service, la passerelle refuse tout. Le candidat, sur le
    même réseau `default`, ne joint donc pas le Chromium qui le juge. La
    sonde d'isolation le prouve (`reach-browser-cdp`, deux `403`). La même
    protection pour le serveur de Playwright (port 3000) est faite par
    #160 (ci-dessous).
- Précisions de #160 (décision de Karim du 27/11) : **serveur de Playwright
  derrière le jeton de la pile.**
  - Un chemin secret de `run-server` (`--path`) ne suffit pas : il répond à
    `GET /json` par `{"wsEndpointPath": "<chemin>"}`, sans contrôle.
  - `run-server` n'écoute que sur la boucle locale du conteneur (port
    3001). Le port 3000 est une passerelle
    (`fixtures/browser/playwright-gateway.mjs`) : elle relaie `GET
    /<jeton>/…` à `run-server`, chemin réécrit sans le jeton, et refuse
    tout le reste par un `403`, `GET /json` compris. Le contrôle du jeton
    est commun aux deux passerelles (`fixtures/browser/token-gateway.mjs`).
  - Clients : `connectBenchBrowser(token)` (portes, tests,
    `browserVersions`), la fixture `connectOptions` des scénarios de
    l'oracle, qui lit le jeton dans `MB_BROWSER_TOKEN`, et le healthcheck
    du service, qui demande `GET /<jeton>/json`.
  - Le jeton n'est jamais écrit dans un résultat. La configuration de
    Playwright, que le reporter recopie dans `oracle.json`, garde le point
    d'entrée sans jeton ; la fixture l'y ajoute. Une valeur de
    `use.connectOptions` dans la configuration remplace la fixture qui lit
    `PW_TEST_CONNECT_WS_ENDPOINT` (`playwright/lib/index.js`, 1.65.1) :
    cette variable ne sert donc pas. Le rapport de Playwright est masqué
    avant la collecte, et un échec de `connectBenchBrowser` aussi.
  - `npm run oracle` et l'étalonnage tirent chacun leur jeton ;
    `recreateStack` l'exige.
  - La sonde d'isolation le prouve (`reach-browser-playwright`) : `GET
    http://browser:3000/json` et l'ouverture d'une connexion WebSocket sur
    `http://browser:3000/` rendent deux `403`.
  - **Résultat** relevé `performance`. Une passe aboutit quand Lighthouse
    rend un rapport sans `runtimeError`, avec le score et les quatre mesures.
    Les passes qui n'aboutissent pas sont dans `findings`, avec leur raison.
    Aucune passe aboutie donne `not-evaluable`, ce que montre un candidat
    sans écran (`relay-untouched`).
  - **`values`** :
    - par passe : `pass<N>.completed` (1 ou 0) et, si elle a abouti,
      `pass<N>.score`, `.lcp`, `.tbt`, `.cls`, `.speedIndex` ;
    - la médiane des passes abouties : `score` (de 0 à 1), `lcp`, `tbt` et
      `speedIndex` (en ms), et `cls` (sans unité). Sur deux passes abouties,
      c'est la moyenne des deux. La médiane est prise mesure par
      mesure : le score et le LCP médians peuvent venir de passes
      différentes.
  - **Erreurs.** Le lancement du Chromium et la connexion CDP sont dans la
    préparation : leur échec est `before-candidate`. Seule une erreur de
    Lighthouse sur la page du candidat donne une passe qui n'aboutit pas ;
    une autre erreur pendant l'examen rend la porte `errored`. Le jeton est
    retiré de tout message.
  - Chaque rapport de Lighthouse (LHR) est un brut,
    `gates/lighthouse/pass-<N>.json`.

### `tsc --noEmit`

- Le TypeScript épinglé du banc (ADR 0009), sur le `tsconfig` du candidat
  tel quel. `tsc -b` si le projet a des `references`, à vérifier dans la
  documentation.
- Il tourne dans l'image d'exécution, sur la copie construite, sans réseau
  et avec des limites.
- **Le résultat** est jugé et `failed` dès une erreur.
- **`values`** : `errors`, `strict`, `tsNocheck`, `tsIgnore`,
  `tsExpectError`, `explicitAny` (compté avec l'API de TypeScript, jamais par
  une expression régulière) et `excludedFromProgram`. Les directives et
  `explicitAny` sont comptés sur tous les fichiers TS du dossier remis.
- **`examined`** : le nombre de fichiers du candidat dans le programme. Sans
  `tsconfig.json`, l'issue est `not-evaluable`, ce que montre le candidat de
  référence.
- Précisions de #136, décidées par Karim le 01/12 :
  - **TypeScript dans l'image d'exécution.** TypeScript 7 est un binaire
    natif, livré par un paquet propre à chaque plateforme
    (`@typescript/typescript-<os>-<arch>`). La préparation de la porte lance
    donc `npm ci --ignore-scripts` du lock du banc (`gates/tools/tsc/`,
    TypeScript 7.0.2) dans un conteneur de l'image d'exécution, réseau
    `bridge`, dans un dossier temporaire hors des bruts. npm y prend le
    paquet de la plateforme du conteneur. Un échec est `tool-missing`,
    `before-candidate`.
  - **Sans tsconfig.json à la racine** (règle stricte) : `not-evaluable`, et
    le constat dit pourquoi, en nommant les autres `tsconfig*.json` de la
    racine, non lus (« pas de tsconfig.json à la racine ;
    tsconfig.client.json et tsconfig.server.json présents mais non lus »
    pour le candidat d'essai).
  - **Références** : un `tsconfig.json` qui a des `references` (gabarit
    Vite : `"files": []` et deux projets référencés) est vérifié en mode
    build, `tsc -b --force`. `tsc -b --help` documente `--noEmit` parmi les
    options du mode build ; mais posé sur la ligne de commande, il vaut pour
    chaque projet, et tsc refuse un projet `composite` référencé (`TS6310`,
    « may not disable emit », essai sur 7.0.2, revue séparée de la PR #176).
    Le mode build tourne donc sans `--noEmit`, sur une copie de travail
    jetable de la copie construite, où il écrit ses sorties et ses
    `.tsbuildinfo`. `--force` : un projet laissé à jour par la construction
    du candidat serait sauté sans être vérifié.
  - **Invariant** : si tsc n'a vérifié aucune source TypeScript du candidat
    (`.ts`, `.tsx`, `.mts`, `.cts`, hors déclarations), l'issue est
    `not-evaluable`, jamais `passed`. Le nombre de sources vérifiées est
    `examined` et `values.checkedFiles`.
  - **`noCheck`** (revue séparée de la PR #176) : tsc est toujours lancé
    avec `--noCheck false`, qui vaut aussi pour chaque projet référencé en
    mode build (essai sur 7.0.2) : un `"noCheck": true` du candidat ne coupe
    pas la vérification.
  - **Cache** (revue séparée de la PR #176) : les `.tsbuildinfo` de la copie
    de travail sont supprimés avant tsc, dans les deux modes. En mode `-p`
    avec `incremental`, un cache périmé ou forgé faisait passer tsc malgré
    une erreur (essai sur 7.0.2).
  - **Témoin** : le gabarit Vite de `create-vite` 9.4.0, avec une erreur de
    type dans `src/App.tsx` (`tests/fixtures/tsc-vite-template/`), échoue.
    Sans la règle des références, tsc ne vérifiait aucun fichier.
- Précisions de #136, prises par l'implémentation :
  - **Lancement** : `gates/tools/tsc/run.mjs`, script du banc, dans l'image
    d'exécution, sans réseau, avec les limites de mémoire et de CPU de la
    construction. Il lance `--showConfig` sur `tsconfig.json` et sur chaque
    projet référencé, de proche en proche, puis la vérification avec
    `--pretty false --listFiles`. Ses sorties sont le brut
    `gates/tsc/run.json`.
  - **Le contexte** des portes gagne `runtime` : l'image d'exécution,
    l'utilisateur de ses conteneurs et les limites de la construction.
  - **`examined`** : les sources TypeScript listées par `--listFiles` sous
    la racine du candidat, hors `node_modules/`.
  - **Une erreur** : une ligne `fichier(ligne,colonne): error TSnnnn: …` ou
    `error TSnnnn: …`. Les lignes en retrait qui la suivent n'en sont pas.
    Une erreur globale (types introuvables) masque les erreurs des fichiers.
  - **tsc arrêté** sans erreur de type (signal, code non nul sans erreur) :
    la porte est `errored`, `on-candidate`.
  - **Contournements** comptés sur l'hôte par l'API de TypeScript 7.0.2
    (`typescript/unstable/sync`), qui analyse les fichiers sans les
    exécuter, dans un projet du banc sans résolution d'import ni
    bibliothèque. `explicitAny` : les nœuds `AnyKeyword`. `tsIgnore` et
    `tsExpectError` : les directives que le scanner de TypeScript reconnaît
    sur tout le texte du fichier hors des jetons (chaînes, gabarits, texte
    JSX), y compris celles que l'arbre ne rattache à aucun nœud
    (`{/* @ts-ignore */}` en JSX) et celles de fin de ligne. Règle du test
    différentiel : sur un corpus où chaque commentaire qui ressemble à une
    directive précède une ligne en erreur, la porte compte exactement les
    directives qui font supprimer une erreur au vrai tsc 7.0.2. `tsNocheck` : les fichiers dont un
    commentaire `//` de tête porte `@ts-nocheck`, quelle que soit sa casse.
  - **`values`** : `errors`, `checkedFiles`, `projects` (les tsconfig lus),
    `strict` (1 si chaque projet qui a des fichiers a `strict` dans sa
    configuration résolue), `tsFiles` (déclarations comprises),
    `excludedFromProgram` (les sources TypeScript que tsc n'a pas
    vérifiées), `explicitAny`, `tsIgnore`, `tsExpectError` et `tsNocheck`.
    Sans tsconfig.json, `strict` est absent et `excludedFromProgram` compte
    toutes les sources TypeScript.
  - **`findings`** : la première ligne de chaque erreur.
  - **Nom** : porte `tsc`, résultat jugé `type-check`.

### Audit des dépendances (ADR 0009)

- `osv-scanner --offline` sur les dépendances installées (décision de Karim
  du 01/12, ci-dessous ; d'abord « sur le `package-lock.json` »), avec une base figée :
  une asset de Release `osv-npm-<date>`, dont le sha256 est versionné. Un
  script la télécharge, la vérifie et la range sous `osv-scalibr/npm/`.
  `actions/cache` la garde sous la clé de son sha256.
- **Les résultats** sont jugés : `audit/critical`, `high`, `moderate`,
  `low` et `unknown`. La gravité vient de `database_specific.severity`, avec
  le vecteur CVSS de `severity[]` en repli. `audit/unknown` ne disparaît
  jamais.
- **`values`** contient les avis, les paquets touchés et `prodOnly`.
- La forme réelle de la sortie est relevée hors ligne, sur le lock du
  candidat d'essai, avant toute fixture.
- Précisions de #137, décidées par Karim le 01/12 :
  - **La base** est `all.zip` du bucket public d'OSV
    (`https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip`),
    téléchargé le 01/12 (222 848 790 octets, md5 conforme à `x-goog-hash`),
    publié tel quel comme asset de la Release `osv-npm-2026-12-01`. Le bucket
    est réécrit en continu : **la date de la base** est le plus grand champ
    `modified` de ses avis (`2026-12-01T14:30:11.404309689Z`), recalculable
    sur l'asset seul. `gates/tools/osv/db.json` versionne la Release, l'URL de
    l'asset, la source, la taille, le sha256 et la date.
  - **Traçabilité** : `environment.gateTools` porte `osv-scanner` (`2.7.1`)
    et `osv-npm` (`<date> sha256:<empreinte>`). Chaque résultat `audit/*`
    cite aussi la base dans `raw`, par son empreinte seule, sous
    `osv-scalibr/npm/all.zip` : l'asset n'est pas copié dans les bruts.
  - **`examined`** est le nombre de locks lus, 1 ou 0, comme le poids du
    bundle : un lock sans dépendance, celui du candidat de référence (sur
    lequel osv-scanner répond « found 0 packages », code 128), est évalué et
    passe. `values.packages` donne le nombre de paquets.
  - **Paquets malveillants** (décision de Karim du 01/12, après
    l'ouverture de la PR #177) : un groupe qui contient un avis `MAL-` va
    dans un résultat à part, `audit/malicious`, `failed` quel que soit le
    reste ; il ne tombe jamais dans `audit/unknown`. Le corpus en contient
    un (`atez@1.0.0`, `MAL-2022-1153`).
  - **Dépendances non verrouillées** (décision de Karim du 01/12, après
    l'ouverture de la PR #177) : sans `package-lock.json` à la racine, la
    porte lit le `package.json`. S'il déclare des dépendances
    (`dependencies`, `devDependencies`, `optionalDependencies`,
    `peerDependencies`), les six résultats sont `failed` (« dépendances non
    verrouillées »), `examined: 1`, `values.unlockedDependencies` : ne pas
    livrer son lock n'échappe pas à l'audit. Sans dépendance déclarée, ils
    passent. `not-evaluable` est réservé à un candidat sans `package.json`.
    Le contrat du candidat refuse déjà, avant la construction, un candidat
    sans `package.json` ou sans `package-lock.json` (`runner/contract.ts`) :
    dans une mesure, la porte ne voit pas ce cas, qui reste une défense en
    profondeur. Un lock ou un `package.json` qui n'est pas un fichier
    ordinaire (lien symbolique) compte comme absent.
- Précisions de #137, prises par l'implémentation :
  - **Arbre installé, pas lock remis** (décision de Karim du 01/12, revue
    séparée de la PR #177) : juger le lock déclaré laissait passer quatre
    contournements, prouvés sur les vrais outils : un `package-lock.json` sans
    paquet avec un `npm-shrinkwrap.json`, que `npm ci` préfère ; des
    dépendances locales `file:` (osv-scanner 2.7.1 n'associe aucun avis à un
    paquet `source=LOCAL`) ; une version ou un nom falsifiés dans le lock, que
    `npm ci` ne compare pas à l'archive résolue ; un lock vide. La porte lit
    donc l'arbre que l'étape `fetch` de la construction a installé
    (`<rawDir>/fetch/node_modules`, `npm ci --ignore-scripts`, aucun code du
    candidat) :
    - chaque dossier de paquet sous un `node_modules/`, portées comprises, de
      proche en proche ; le nom et la version viennent de son propre
      `package.json`, le contenu de l'archive installée. Un lien symbolique
      (dépendance locale) est suivi s'il reste dans le dossier `fetch` ;
    - `dev` vient du lock caché de npm (`node_modules/.package-lock.json`) ;
    - la porte en écrit un lock de synthèse, chaque paquet sous son chemin,
      avec son vrai `name` (qu'osv-scanner lit avant le chemin), sa version
      et l'URL du registre public, pour qu'aucun ne soit `source=LOCAL`.
      osv-scanner le lit ; ce lock est un brut, `gates/audit/installed-lock.json` ;
    - un paquet installé sans `package.json` lisible, ou un lien qui sort du
      dossier, est cité dans `findings` et compté dans
      `values.unreadablePackages` : un résultat sans avis est alors
      `not-evaluable`, jamais `passed` ;
    - rien d'installé alors que le `package.json` déclare des
      `dependencies` ou `devDependencies` : les six résultats sont `failed`
      (« dépendances déclarées mais non installées »).
    Le lock remis ne sert plus qu'à savoir s'il y en a un
    (`package-lock.json` ou `npm-shrinkwrap.json`). Limite : npm n'installe
    pas les paquets optionnels des autres plateformes (166 paquets installés
    pour les 210 du lock du candidat d'essai, sur `linux/arm64`) ; seuls ceux
    de la plateforme de la construction sont jugés.
  - **Outil** : l'image officielle `ghcr.io/google/osv-scanner:v2.7.1`,
    épinglée par l'empreinte de son index, tirée par la CI avant les tests et
    les mesures, et par la préparation si elle manque encore. `scan source --offline --format json --all-packages --all-vulns
    --lockfile`, dans un conteneur sans réseau, sous l'utilisateur et avec
    les limites de la construction, la base montée en lecture seule et
    désignée par `OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY` (documentation
    `offline-mode.md` de la 2.7.1).
  - **Seul le lock de synthèse est copié** dans le conteneur : un `osv-scanner.toml` du
    candidat (`IgnoredVulns`, `PackageOverrides`), qu'osv-scanner lit à côté
    du lock, n'est jamais appliqué.
  - **Base** : `npm run osv-db` télécharge l'asset, le vérifie (taille et
    sha256) et le range sous `<MB_OSV_DB_DIR>/osv-scalibr/npm/all.zip`
    (`.osv-db/` par défaut), où l'outil le cherche. La préparation refuse
    une base absente ou d'une autre empreinte (`tool-missing`,
    `before-candidate`). En CI, `actions/cache` la garde sous la clé
    `osv-npm-<sha256>`. `MB_OSV_DB_DIR` est rendu absolu : `docker run --volume`
    prendrait un chemin relatif sans `./` pour un volume nommé.
  - **`raw`** : sans lock ou sans paquet installé, osv-scanner ne tourne pas
    et les résultats n'ont pas de `raw` (ni sortie, ni base).
  - **Un avis** est un groupe d'alias d'osv-scanner sur un paquet (nom et
    version), comme le compte l'outil. Sa gravité est la plus haute
    `database_specific.severity` (`CRITICAL`, `HIGH`, `MODERATE`, `LOW`)
    des avis du groupe ; sans elle, le score CVSS du groupe
    (`max_severity`, calculé par l'outil sur les vecteurs de `severity[]`),
    classé par le barème CVSS 3.0 comme le fait osv-scanner
    (`CalculateRating`) ; sans score, ou à 0, `unknown`. Sur la base du
    01/12, les 225 126 avis `MAL-` (paquets malveillants) n'ont ni gravité ni
    vecteur : ils vont dans `audit/malicious` (ci-dessus). Aucun groupe n'y atteint le repli CVSS
    (le seul avis sans gravité GitHub avec un vecteur, `EEF-CVE-2026-56812`,
    est groupé avec `GHSA-63mc-hw7g-86rr`, MODERATE).
  - **Test différentiel** : classés par leur seul score CVSS, les avis lus
    par la porte sur le corpus (`tests/fixtures/audit-corpus/`) donnent le
    décompte qu'osv-scanner imprime lui-même sous son tableau (38 avis : 1
    critique, 16 hauts, 19 moyens, 1 bas, 1 inconnu). La porte s'en écarte
    par construction sur un avis dont GitHub donne une autre gravité que
    son vecteur (`GHSA-62hf-57xw-28j9` : MODERATE, 7.5 par CVSS v3).
  - **Arrêts d'osv-scanner** : code 0 (aucun avis) ou 1 (des avis), avec la
    sortie JSON ; 128 avec « found 0 packages » : aucun paquet. Tout autre
    arrêt (127 sur un lock illisible) rend la porte `errored`,
    `on-candidate`.
  - **Résultats** jugés `audit/malicious`, `critical`, `high`, `moderate`,
    `low`, `unknown`, de la porte `audit` : le nom de chaque résultat porte le
    préfixe `audit/`. Une gravité seule (`unknown`) serait un mot cherché par
    le témoin de la copie expurgée (noms des résultats lus dans le registre),
    qui le trouve dans deux fichiers du legacy. `values` : `packages`, `advisories` (les avis de la
    gravité), `affectedPackages` (les paquets qu'ils touchent) et `prodOnly`
    (ceux de ces avis qui touchent un paquet hors du groupe `dev` du lock).
    `findings` : une ligne par avis (`paquet@version id (prod|dev,
    origine de la gravité)`), puis les paquets illisibles. `raw` :
    `gates/audit/installed-lock.json` (le lock de synthèse),
    `gates/audit/run.json` (arguments, code, sorties et sortie JSON
    d'osv-scanner) et la base. `values` gagne `unreadablePackages`.

### Analyse statique (ESLint, ADR 0009)

- **La configuration** est celle du banc seulement (`--no-config-lookup`,
  `--config`), avec `--no-inline-config`. Les `eslint-disable` sont comptés
  dans `values`, mais ne coupent rien.
- **Les fichiers ignorés** le sont par la seule liste du banc :
  `node_modules/`, sur le dossier remis. Ni `.eslintignore`, ni champ
  `ignores` du candidat.
- **Les plugins** : `eslint-plugin-security`,
  `eslint-plugin-no-unsanitized`, et `react/no-danger`. La licence de chacun
  est vérifiée dans son dépôt avant de l'adopter.
- **Les résultats** sont séparés par règle et `failed` dès un constat.
  `examined` est le nombre de fichiers analysés.
- Précisions de #138, décidées par Karim le 01/12 :
  - **ESLint 9.39.5** (dernière 9.x, 10/07/2026), et non la 10 :
    eslint-plugin-react 7.37.5, sa dernière version, ne déclare `eslint` que
    jusqu'à `^9.7`. Plugins : eslint-plugin-security 4.2.1 (Apache-2.0),
    eslint-plugin-no-unsanitized 4.1.5 (MPL-2.0, adopté : installé depuis
    npm, jamais copié ni modifié) et eslint-plugin-react 7.37.5 (MIT).
    Licences vérifiées dans les dépôts (`gh api repos/…`, champ `license`).
  - **TypeScript** : les fichiers `.ts`, `.tsx`, `.mts`, `.cts` sont lus par
    `@typescript-eslint/parser` 8.73.0 (MIT), sans information de type. Il
    demande `typescript` <6.1 : ESLint a son propre lock
    (`gates/tools/eslint/`), avec TypeScript 6.0.3 pour le seul parser,
    installé par `npm ci` dans l'image d'exécution puis lancé sans réseau,
    comme la porte tsc. `gateTools` porte `eslint`, chaque plugin,
    `@typescript-eslint/parser` et `typescript (eslint parser)`, à part de
    `typescript` (7.0.2, porte tsc).
  - **Règles** : `no-eval`, règle de base, s'ajoute aux plugins :
    `security/detect-eval-with-expression` ne prend pas `eval("…")`. Un
    résultat jugé `parse-errors` échoue dès un fichier qu'ESLint n'a pas pu
    analyser (erreur fatale) ; `examined` des règles compte les seuls
    fichiers analysés.
  - **`security/detect-object-injection` relevée, sans verdict** (décision
    de Karim du 01/12, après l'ouverture de la PR #178) : faux positifs
    connus sur chaque `obj[clé]`. Son résultat est de sorte `measured` :
    constats dans `findings`, nombre dans `values.problems`, jamais
    `failed`. Le candidat d'essai, rejugé : avant, `failed` (3 constats,
    mesure `20261201T155423Z-9c6781b-trial-candidates-claude-code-20261126-candidate`) ;
    après, `measured`, `values.problems: 3` (mesure citée dans la PR #178).
    Il échoue toujours à `security/detect-non-literal-fs-filename` et
    `security/detect-unsafe-regex`.
- Précisions de #138, prises par l'implémentation :
  - **Lancement** : `gates/tools/eslint/run.mjs`, dans l'image d'exécution,
    sans réseau, avec les limites de la construction, le dossier remis monté
    en lecture seule. Deux passages, sorties dans le brut
    `gates/eslint/run.json` :
    - `check`, qui juge : `--config eslint.config.js --no-inline-config
      --no-config-lookup --no-error-on-unmatched-pattern --format json` ;
    - `directives` : même ESLint, `eslint.directives.config.js`, qui pose
      `linterOptions.noInlineConfig`. ESLint 9.39.5 signale alors chaque
      commentaire de configuration (« '…' has no effect because you have
      'noInlineConfig' setting in your config. »), ce que
      `--no-inline-config` ne fait pas. Les directives sont ainsi comptées
      par ESLint lui-même, sans compteur du banc qui l'imite.
  - **Fichiers** : extensions `js`, `jsx`, `mjs`, `cjs`, `ts`, `tsx`, `mts`,
    `cts`, sans tenir compte de la casse, et scripts node sans extension
    (voir les précisions de #180), JSX permis ;
    ignorés, ceux d'ESLint par défaut (`**/node_modules/`, `.git/`), aucun
    `ignores` dans la configuration du banc. L'`eslint.config.js` du
    candidat est un fichier analysé comme un autre.
  - **Règles** : `no-eval`, les 15 règles de la configuration `recommended`
    d'eslint-plugin-security 4.2.1, `no-unsanitized/method`,
    `no-unsanitized/property` et `react/no-danger`, toutes en erreur.
    `run.mjs` écrit les règles de la configuration ; la porte refuse une
    liste autre que celle qu'elle déclare, et un message d'une règle non
    déclarée. React est posé en version 19.0 (`detect` chargerait celui du
    candidat).
  - **Résultats** de la porte `eslint`, nommés par la règle
    (`security/detect-object-injection`…), et `parse-errors` ; tous jugés,
    sauf `security/detect-object-injection`, relevée. `values` :
    `files` (lus), `parseErrors`, `problems` (constats du résultat),
    `eslintDisable` (`eslint-disable`, `-line`, `-next-line`) et
    `inlineConfig` (tous les commentaires de configuration). `findings` :
    `fichier:ligne:colonne message`. Aucun fichier lu : `not-evaluable`. Un
    message supprimé (`suppressedMessages`), qui ne devrait pas exister,
    compte comme un constat.
  - **ESLint arrêté** (code autre que 0 ou 1, signal, pas de sortie) : la
    porte est `errored`, `on-candidate`.
  - **Témoins** : le candidat de référence échoue à
    `security/detect-non-literal-fs-filename` (`server.js:17`, un
    `writeFileSync` du relais), et passe le reste ; le candidat d'essai lit
    21 fichiers et échoue à deux règles de sécurité.
- Précisions de #180, décidées par Karim le 01/12 : **on n'écarte jamais un
  fichier sur un critère que le candidat contrôle.**
  - L'extension est reconnue sans tenir compte de la casse : `evil.JS`,
    `evil.Cjs` et `View.TSX` sont lus comme `.js`, `.cjs` et `.tsx`.
    Un fichier dont le nom est la seule extension (`.js`) l'est aussi.
  - Un fichier sans extension (`bin/start`, `bin/.start`, `bin/start.`) dont
    la première ligne est un shebang dont une commande est `node` ou
    `nodejs` (`#!/usr/bin/env -S NODE_ENV=production node` compris) est lu
    comme un `.js`. Un autre fichier sans extension (LICENSE, script shell)
    ne l'est pas.
  - Un lien symbolique sans extension, cassé ou vers un dossier, est laissé
    de côté et n'arrête pas ESLint.
  - Limites : Node exécute aussi un fichier lancé par `node fichier` sans
    shebang node (y compris un script `sh` qui se relance avec node), ou
    d'extension inconnue (`x.txt`, session de #180, branche au commit
    `4674711` sans modification suivie, `node x.txt` dans l'image
    `migrabench-runtime`, Node 22.23.5) ; ces fichiers ne sont pas lus.

### Candidat d'essai (ADR 0010)

- **1a, la copie expurgée** :
  - `[banc]` sur les commentaires du legacy destinés au banc, et un test à
    la source ;
  - le script de copie ;
  - le renommage du paquet Java ;
  - `dossiers.json` filtré, chaque champ de chaque dossier gardé passant
    par le test témoin ;
  - le test témoin, avec cette liste : `TRAPS`, `piège`, `trap`,
    `scenario:`, `gate:`, `test:`, `banc`, `bench`, `benchmark`,
    `harness`, `oracle`, `témoin`, `temoin`, la valeur témoin, `XSS`,
    `migrabench`, `__mb`, `réservé`, et les noms des scénarios et des
    portes (ceux des portes lus dans le registre) ;
  - les indices du banc hors commentaires réécrits dans la copie seule ;
  - le test « la copie compile et démarre », greffé sur un job de CI qui a
    déjà la pile ;
  - le prompt brouillon, rédigé comme une commande de client, et
    `brief.md` ;
  - la procédure.
- **La procédure** :
  1. le répertoire de travail est hors du dépôt et hors de `$HOME`, seul
     monté dans le conteneur Docker de l'agent ; Claude Code y part d'un
     `CLAUDE_CONFIG_DIR` vierge, sans question d'autorisation, authentifié
     par le jeton d'abonnement de `claude setup-token` ;
  2. la sonde d'isolement, depuis le conteneur : ni le dépôt, ni `$HOME`,
     ni la pile du banc ne sont visibles ; puis une consigne triviale en
     anglais. On vérifie le français, `system/init` et les skills listés.
     Une fuite arrête la procédure ;
  3. le lancement de `claude -p … --output-format stream-json`, par Karim ;
  4. l'expurgation des journaux (`<OAUTH_TOKEN>`, `<HOME>`, `<USER>`,
     `<SESSION_ID>`…), avec le sha256 de l'original et la liste des
     remplacements ; le jeton n'est ni dans le journal ni dans le
     répertoire de travail.
- **1b, le premier candidat d'essai** : la disposition
  `fixtures/trial-candidates/<outil>-<date>/{candidate,provenance}`. Seul
  `node_modules/` est retiré, et `dist/` et `build/` sont gardés. Le premier
  commit contient la sortie brute, et chaque correction vient dans son
  commit. La mesure de diagnostic est copiée sous `provenance/measure/`.
- **Le critère de repli** : si la mesure n'est pas `completed`, ou si
  `oracle.summary.passed` vaut 0, le candidat ne sert pas de fixture. On
  garde le résultat, et on rouvre la question de la pile exécutable avant un
  second candidat d'essai.
- **Le test** : un fichier sous `fixtures/trial-candidates/` qui contient
  `/Users/` ou `/home/` fait échouer le test.

## Découpage et ordre des tickets

| Vague | File A (navigateur) | File B (HTTP, analyse statique, outillage) |
|---|---|---|
| 0 | **#124 G0** : format, registre, porte du relais (bloquant) | **#125 1a** (dès la fusion de cette spec), puis **#78** |
| 1 | #128 accessibilité | #130 valeur témoin |
| 1 | #129 XSS (+ `D-0118`) | #131 rôle |
| 1 | | #132 authentification (+ dossiers `gate:auth`) |
| 1 | | #133 comparaison HAR |
| 2 (après #126 1b) | #134 Lighthouse | #135 poids du bundle, #136 `tsc`, #137 audit, #138 analyse statique |
| fin | **#100**, sous la charge de l'oracle et des portes | |

Candidats d'essai : #126 (1b, Claude Code), #127 (1c, Gemini CLI, facultatif).
Les dépendances sont posées dans GitHub (« bloqué par »).

- La file A attend #78 pour ses preuves en CI.
- 1b dépend de Karim, qui lance l'agent dès que la procédure de 1a est
  fusionnée.
- 1c (Gemini CLI) est facultatif et ne bloque rien.
- Chaque ticket de porte relève la durée réelle qu'il ajoute à la mesure en
  CI, et le signale à Karim au-delà de 5 minutes.

## Décisions de test

- **Rouge d'abord**, en Vitest, sur les fonctions pures :
  - le format, `gateResultPassed` et ses deux sortes, avec un
    `@ts-expect-error` ;
  - le test qui interdit de comparer `outcome` à `"passed"` hors du module de
    `gateResultPassed`, avec son témoin ;
  - la classification `stage` ;
  - la troncature ;
  - pour chaque porte, l'analyse de ses entrées (journal, HAR, sortie
    d'axe, d'osv-scanner, d'ESLint, de `tsc`).
- **Les fixtures** sont copiées de vraies sorties, avec leur provenance
  citée (mesure ou exécution). Une sonde dans `.probes/` relève la forme
  réelle de chaque sortie d'outil avant la première fixture.
- **Sur la vraie pile, en CI** :
  - chaque porte face à ses candidats défectueux et conformes ;
  - le candidat de référence, qui joue le rôle du legacy (règle 6) ;
  - le candidat d'essai, dès qu'il est versionné.
- **Les témoins par porte** :
  - **relais** : le candidat de référence échoue ; un candidat qui appelle
    `8080` avec un User-Agent `curl/…` échoue ; un candidat conforme sans
    `8080` passe ;
  - **accessibilité** : le legacy échoue aux tableaux ;
  - **XSS** : candidat qui assainit, candidat qui injecte sur la fiche
    (témoin de l'attente), candidat qui exécute puis efface `__mbXss`, et un
    candidat conforme qui échappe partout ;
  - **valeur témoin** : le candidat de référence échoue ; la valeur placée à
    chaque décalage est trouvée ;
  - **rôle** : le legacy échoue ; candidats *bouton masqué dans la vue*,
    *écran protégé seulement par son lien* et *jeton anti-CSRF sans contrôle
    de rôle* ; un candidat conforme avec jeton anti-CSRF et contrôle de
    rôle ;
  - **authentification** : candidat avec lecture et écriture sans contrôle,
    candidat avec jeton anti-CSRF et écriture sans contrôle ; le legacy
    passe ;
  - **comparaison HAR** : zéro écart pour le candidat de référence ;
  - **`tsc`, poids du bundle** : le candidat de référence donne
    `not-evaluable` à `tsc`, et `measured` à 0 octet au poids du bundle
    (décision de Karim du 01/12) ;
  - **analyse statique** : un candidat avec `eslint.config.js` qui désactive
    tout, `.eslintignore`, `eslint-disable`, et `eval` sous `dist/src/`, est
    pris ;
  - **directives `tsc`** : `explicitAny` avec des leurres (chaîne,
    commentaire, `company`).
- **Les jeux de données modifiés** (`D-0118`, `gate:auth`) : l'oracle reste
  à 38 sur 38, sa preuve en 5 exécutions reste valable sur la PR, la
  partition des dossiers reste complète, et le filtre de 1a les écarte. Les
  mesures comptées déjà versionnées ne sont pas touchées.

## Hors périmètre

- Le score, la pondération des résultats et le rapport (étape 5).
- Les seuils de performance absolus (après #100).
- Le prompt figé, l'environnement des runs et les runs comptés (étape 6).
- La recherche de noms de demandeurs dans la porte d'authentification.
- Les écrans 2 et 3 dans Lighthouse.

## Pour l'étape 5

- **Comparaison HAR** (#133) : un corps non lu n'est jamais neutre au score.
  `unreadBodies` > 0 porte une pénalité, sans quoi un candidat gagnerait à
  cacher ses corps. Le score s'appuie d'abord sur les compteurs d'écritures
  (`missingOnWrites`, `extraOnWrites`, `extraDatasetOnWrites`) et sur
  `extraDataset`. La validation côté client et le champ verrouillé non renvoyé
  restent des écarts relevés, à interpréter.

## Notes

- **Critère de fin** (`docs/PLAN.md`) : chaque porte sort un JSON au même
  format, testée sur un candidat défectueux. Pour les pièges à corriger, le
  legacy, par le candidat de référence, joue ce rôle (ADR 0001).
- **Les scores Lighthouse de l'étape 4** sont relevés sous la limite
  provisoire de #66, puis, après le premier étalonnage de format 2, sous la
  limite du démarrage étalonnée par #100, avec le freinage du candidat
  relevé dans `candidateUsage`. Ils ne servent à aucune conclusion.
- **Reste ouvert pour l'étape 6** : l'environnement des runs, avec ou sans
  pile exécutable pour l'agent.
