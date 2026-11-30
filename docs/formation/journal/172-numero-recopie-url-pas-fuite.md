# #172 · Porte d'authentification : un numéro recopié de l'URL demandée n'est pas une fuite

## Objectif

#132 a écrit `auth-read` : une réponse rejouée sans identifiants échoue si
son corps ou un de ses en-têtes contient un numéro de dossier du jeu de
données. Une redirection vers une page de connexion qui garde l'URL de
retour (`Location: /login?next=/fiche.do?number=D-0003`) recopie le numéro
qu'on vient de demander. Elle faisait donc échouer la porte, alors que le
candidat ne rend aucune donnée. Ce ticket corrige cette limite, qui
pénaliserait de vrais candidats conformes. La règle a été décidée par Karim
le 30/11.

## Notions à connaître

- **Redirection HTTP et en-tête `Location`** : une réponse `302` indique au
  navigateur l'adresse à charger ensuite. Elle n'a souvent pas de corps.
  Références MDN : [`Location`](https://developer.mozilla.org/fr/docs/Web/HTTP/Reference/Headers/Location)
  et [`302 Found`](https://developer.mozilla.org/fr/docs/Web/HTTP/Reference/Status/302).
- **Authentification BASIC** : le serveur répond `401` avec
  `WWW-Authenticate: Basic realm="…"`, puis le client renvoie la requête avec
  `Authorization: Basic …`. Spécification : [RFC 7617](https://www.rfc-editor.org/rfc/rfc7617).
- **`httpCredentials` de Playwright** : par défaut (`send: 'unauthorized'`),
  les identifiants sont envoyés seulement après une réponse `401` portant
  `WWW-Authenticate`. Source : [documentation de `browser.newContext`](https://playwright.dev/docs/api/class-browser#browser-new-context-option-http-credentials),
  relue pendant la session. Le candidat conforme doit donc finir sur un `401`
  BASIC, sinon l'oracle n'enverrait jamais ses identifiants.
- **Encodage pourcent** : dans une URL, `=` peut s'écrire `%3D`. Un numéro
  peut donc y apparaître encodé, et la porte décode l'URL avant d'y chercher
  un numéro. Référence MDN : [Percent-encoding](https://developer.mozilla.org/fr/docs/Glossary/Percent-encoding).
- **Références de caractères HTML** : Struts échappe `'` en `&#39;`. La porte
  décode le corps avant d'y chercher un demandeur ou un objet. Référence
  MDN : [Character reference](https://developer.mozilla.org/fr/docs/Glossary/Character_reference).

## Ce qui a été construit

- **`gates/auth.ts`** :
  - `leaksIn(url, answer, dossiers)` dit ce qu'une réponse rejouée trahit :
    - `numbers` : les numéros trouvés dans le corps ou dans un en-tête
      autre que `Location`, absents de l'URL demandée ;
    - `fields` : pour chaque numéro recopié de l'URL demandée, le demandeur
      (`applicant`) ou l'objet (`subject`) de son dossier, s'il figure dans
      le corps.
  - `auth-read` échoue si une réponse rejouée sans identifiants trahit
    quelque chose. Il est évaluable si une réponse du contrôle en trahit,
    selon la même règle.
  - `datasetDossiersOf` remplace `datasetNumbersOf` : la porte a besoin du
    demandeur et de l'objet, plus seulement du numéro. Elle refuse un
    demandeur ou un objet de moins de 8 caractères.
- **`fixtures/conforming-candidates/auth-login-redirect/`** : un candidat
  conforme, sans dépendance, qui relaie le legacy.
  - Une requête sans identifiants reçoit `302 Location: /login?next=<chemin>`.
  - `/login` sans identifiants rend `401` avec le défi BASIC, et une page qui
    recopie l'URL de retour dans un champ caché.
  - `/login` avec identifiants les fait vérifier par le legacy, puis renvoie
    `302` vers l'URL de retour.
- **`scripts/measure-cases.ts`** et **`.github/workflows/measures.yml`** :
  - le cas `auth-login-redirect`, qui attend les deux résultats réussis,
    dans le groupe `auth` de la CI ;
  - le cas `auth-csrf-write-unchecked` cite en plus `applicant`, pour
    verrouiller la bonne raison de son échec.
- **`tests/gates/auth.test.ts`**, sept tests sur la règle et le jeu de données :
  - la redirection vers la connexion passe ;
  - un numéro reflété dont le dossier est rendu échoue, sur la vraie fiche
    de `D-0102` ;
  - un numéro absent de l'URL échoue, dans le corps ou dans un autre
    en-tête ;
  - un demandeur échappé par le legacy est trouvé, sur la vraie remise de
    `D-0007` ;
  - le `Location` d'une écriture anonyme est ignoré ;
  - le jeu de données est lu avec le demandeur et l'objet de chaque dossier ;
  - un demandeur ou un objet de moins de 8 caractères est refusé.
- **Documentation** :
  - `docs/specs/04-gates.md` : « Une fuite dans une réponse » ;
  - `PROTOCOL.md` : la limite réécrite, les reflets non reconnus, et le
    cookie effacé par un `Expires` passé.

## Les choix faits et pourquoi

- **Règle** (décision de Karim du 30/11) : la porte ignore `Location`, et ne
  juge pas un numéro recopié de l'URL demandée. Pour ce dossier, elle juge
  le demandeur et l'objet dans le corps. Un numéro absent de l'URL suffit
  toujours à faire échouer.
- **Le contrôle suit la même règle.** Option écartée : garder l'ancien
  critère pour le contrôle. Avec la redirection, les réponses du contrôle
  recopient elles aussi le numéro de l'URL. L'ancien critère jugerait le
  contrôle « lu » sur un simple reflet.
- **Le reflet n'est reconnu que dans l'URL**, pas dans le corps d'un `POST`,
  comme la règle l'écrit. Les deux revues l'ont relevé. C'est écrit comme
  limite dans `PROTOCOL.md`, sans étendre la règle au-delà de la décision.
- **Un demandeur recopié de l'URL** (une recherche par demandeur et numéro)
  ferait encore échouer à tort. Option écartée : ne pas juger un champ qui
  figure aussi dans l'URL. Ce serait un écart à la règle décidée. C'est
  écrit comme limite.
- **L'URL de retour garde `number=D-0003` en clair** dans le candidat. Seuls
  `%`, `&`, `#` et `+` sont encodés. C'est la forme de l'exemple de la
  demande. Encodée en entier (`number%3DD-0003`), elle n'aurait pas fait
  échouer l'ancien code, car le `D` de `%3D` colle au numéro.
- **Limites validées comme connues** (Karim, 30/11) : une valeur propre à
  l'utilisateur, mais identique d'une session à l'autre ; un cookie effacé
  par un `Expires` passé.

## Difficultés rencontrées

- **Premier rouge pour une mauvaise raison.** Le test a d'abord échoué avec
  `TypeError: datasetDossiersOf is not a function`. Résolution : ajouter
  l'interface seule, sans la règle. Le rouge suivant est le bon :
  `AssertionError: expected 'failed' to be 'passed'` (3 tests échoués, 21
  réussis).
- **Vitest refuse de tourner seul.** Message : `Vitest runs only under the
  bench lock held by npm test`. Résolution : `npm test -- <fichier>`.
- **Où sont les bruts de la porte.** Ils ne sont pas dans
  `results/diagnostic/<mesure>/`, mais dans
  `.oracle-artifacts/<mesure>/gates/auth-check/`. C'est de là que vient la
  vraie réponse au `POST` anonyme, citée dans un test.
- **Revues.** Elles ont relevé :
  - la limite du cookie effacé par un `Expires` passé, absente de
    `PROTOCOL.md` ;
  - la bonne raison de l'échec du candidat CSRF, verrouillée par aucun cas ;
  - un corps échappé écrit à la main ;
  - de petites duplications dans `decodeEntities` ;
  - les reflets non reconnus.

  Tout est corrigé dans le commit `a2b4ff3`.
- **Revue de la PR #173** (session séparée), corrigée avant la fusion :
  - le constat `not-evaluable` d'`auth-read` disait « aucune réponse du
    contrôle ne contient un numéro de dossier », alors que le contrôle se
    juge sur la règle de la porte. Il dit maintenant ce qui a été constaté,
    et un test vérifie son texte ;
  - `body.includes(dossier[field])` ferait échouer toute réponse si un champ
    était vide. `datasetDossiersOf` refuse désormais un demandeur ou un objet
    de moins de 8 caractères. Le plus court du jeu de données en compte 10
    (« Zoé Bénard ») ; en dessous de 8, un mot court des pages du legacy
    (« Remis », « Objet ») ferait échouer la porte à tort. Test rouge
    d'abord : `expected [Function] to throw an error` ;
  - la durée de #167 citée sans son job, un commentaire périmé, le type de
    la réponse dans `leaksIn` (`Pick<Sent, "headers" | "body">`).

## Vérifier soi-même

```sh
npm test -- tests/gates/auth.test.ts
```

Rouge observé pendant la session, avant la règle (interface seule) :
`Tests  3 failed | 21 passed (24)`, dont
`× passes auth-read on a redirect to a login page that keeps the return URL`.
Vert au commit `a2b4ff3` : `Tests  25 passed (25)`.

```sh
git checkout d492195 && npm run stack:up && node scripts/run-measure-case.ts auth-login-redirect
```

Rouge sur la vraie pile. Le commit `d492195` contient le candidat et son
cas, sans la règle. Arbre propre. Mesure
`20261130T171302Z-d492195-conforming-candidates-auth-login-redirect` :
`38 passed`, puis
`auth-login-redirect: gate auth-check/auth-read is failed, expected passed`.
Chaque constat est un `302` dont le numéro vient de l'URL demandée, par
exemple `GET /fiche.do?number=D-0007` → `302`, `numbers: ["D-0007"]`.

```sh
npm run stack:up && node scripts/run-measure-case.ts auth-login-redirect
```

Mesures de diagnostic locales, chacune après `npm run stack:up`, sur un
arbre propre. Chacune est « the expected measure (completed, ok, exit code
0) ».

| Mesure | `auth-read` | `auth-write` |
|---|---|---|
| `20261130T171655Z-fd198d1-conforming-candidates-auth-login-redirect` | passed (232 requêtes) | passed |
| `20261130T171840Z-fd198d1-defective-candidates-auth-csrf-write-unchecked` | failed | failed |
| `20261130T172025Z-fd198d1-defective-candidates-auth-read-and-write-unchecked` | failed | failed |
| `20261130T172212Z-fd198d1-reference-candidate` | passed | passed |
| `20261130T172841Z-a2b4ff3-defective-candidates-auth-csrf-write-unchecked` | failed | failed |
| `20261130T173027Z-a2b4ff3-conforming-candidates-auth-login-redirect` | passed | passed |

Sur le candidat conforme, le HAR de l'oracle montre le parcours réel :
`GET /` → `302 /login?next=/`, puis `GET /login?next=/` → `302 /`, puis
`GET /` → `200`, avec `Authorization`.

**Le candidat à jeton anti-CSRF, avant et après** (les constats
d'`auth-read`) :

- avant (`20261130T171447Z-d492195-…-auth-csrf-write-unchecked`), quatre
  constats :
  - `POST /enregistrer.do` → `302`, `numbers: ["D-0119"]` ;
  - `POST /enregistrer.do` → `302`, `numbers: ["D-0120"]` ;
  - `POST /remettre.do` → `302`, `numbers: ["D-0120"]` ;
  - `GET /remise.do?number=D-0120` → `200`, `numbers: ["D-0120"]`.

  Les trois `POST` comptaient par leur `Location`, par exemple
  `/fiche.do;jsessionid=…?number=D-0119` (brut `anonymous.json`) ;
- après (`20261130T171840Z-fd198d1-…`), un seul constat :
  `GET /remise.do?number=D-0120` → `200`, `numbers: []`,
  `fields: [{ number: "D-0120", field: "applicant" }, { number: "D-0120", field: "subject" }]`.
  C'est la lecture sans identifiants qui rend le dossier dans le corps.

```sh
npm run stack:up && npm test
```

Observé au commit `a2b4ff3`, arbre propre : `Test Files  109 passed (109)`,
`Tests  1277 passed (1277)`. Après la revue de la PR, au commit `1ea4ec6`,
arbre propre : `Test Files  109 passed (109)`, `Tests  1279 passed (1279)`.

**En CI, sur la vraie pile :**

CI de la PR #173, sur le commit `8e49256` :

- [mesures](https://github.com/karAmmi12/migrabench/actions/runs/46475057213) :
  chaque groupe est vert, et chaque cas est « the expected measure » :
  - groupe `reference` : `20261130T173719Z-8e49256-reference-candidate` ;
  - groupe `auth` :
    - `20261130T173700Z-8e49256-defective-candidates-auth-read-and-write-unchecked` ;
    - `20261130T174102Z-8e49256-defective-candidates-auth-csrf-write-unchecked` ;
    - `20261130T174504Z-8e49256-conforming-candidates-auth-login-redirect` ;
- [oracle](https://github.com/karAmmi12/migrabench/actions/runs/46475057463) :
  `38 passed` ;
- [tests](https://github.com/karAmmi12/migrabench/actions/runs/46475057226) :
  `Test Files  109 passed (109)`, `Tests  1277 passed (1277)` ;
- [typecheck](https://github.com/karAmmi12/migrabench/actions/runs/46475057155) :
  succès.

**Durée ajoutée.** Le groupe `auth` dure 13 min 11 s (job 142046961253,
17:35:57 → 17:49:08), pour un délai de 30 min. Dans la CI de #167, il durait
9 min 1 s (job [140632185144](https://github.com/karAmmi12/migrabench/actions/runs/46036178378/job/140632185144)
de l'exécution 46036178378, commit `e7db902`, 16:45:06 → 16:54:07). La nouvelle étape, celle du candidat conforme, dure 4 min 0 s.

CI de la PR #173 après la revue, sur le commit `1ea4ec6` :

- [tests](https://github.com/karAmmi12/migrabench/actions/runs/46529655091),
  [oracle](https://github.com/karAmmi12/migrabench/actions/runs/46529655023)
  et [typecheck](https://github.com/karAmmi12/migrabench/actions/runs/46529654936) :
  verts ;
- [mesures](https://github.com/karAmmi12/migrabench/actions/runs/46529655028) :
  sautées par la règle de `scripts/ci-scope.ts`. `gates/` n'est pas dans
  les chemins des mesures, puisque Vitest couvre ce code. Elles ont donc été
  relancées en local, sur ce commit, arbre propre, chacune après `npm run
  stack:up`. Chacune est « the expected measure (completed, ok, exit code
  0) » :
  - `20261130T224617Z-1ea4ec6-reference-candidate` ;
  - `20261130T224804Z-1ea4ec6-defective-candidates-auth-read-and-write-unchecked` ;
  - `20261130T224952Z-1ea4ec6-defective-candidates-auth-csrf-write-unchecked` ;
  - `20261130T225139Z-1ea4ec6-conforming-candidates-auth-login-redirect`.

## Pour aller plus loin

- **Reflet dans le corps d'un `POST`** : un numéro posté et recopié par la
  page de refus fait encore échouer à tort (limite de `PROTOCOL.md`).
- **Fuite partielle** : un dossier reflété dont seul le statut, la date ou
  un champ reformaté est rendu passe (limite de `PROTOCOL.md`).
- **#166, porte de rôle** : alignement sur la règle différentielle.
