# #216 · auth-read : toute valeur de la requête rejouée est un reflet, pas seulement le numéro

## Objectif

Depuis #195, seul le numéro de dossier était reconnu comme reflet. Un candidat
conforme dont la page de refus réaffiche le formulaire saisi (demandeur, objet)
échouait donc à `auth-read`. Le ticket étend le reflet à toute valeur de la
requête rejouée.

## Notions à connaître

- **Reflet** : une valeur que la réponse recopie de la requête qu'on lui a
  envoyée ; elle n'apprend rien à celui qui l'a envoyée
  (`docs/specs/04-gates.md`, « Authentification »).
- **Corps d'un formulaire** : les champs y sont encodés, en
  `application/x-www-form-urlencoded` ; `URLSearchParams` les lit. Source de
  référence (MDN) : https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams
- **`decodeURIComponent`** : décode les séquences `%XX` et lève une erreur sur
  une séquence mal formée. Source de référence (MDN) :
  https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/decodeURIComponent
- **Assertion arrière d'une expression régulière** (`(?<!…)`) : exige qu'un motif
  ne précède pas ; elle sert à chercher un statut en mot entier et une date hors
  d'une suite de chiffres. Source de référence (MDN) :
  https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Lookbehind_assertion

## Ce qui a été construit

- `gates/auth.ts` : un dossier porte aussi son statut et ses dates ; `leaksIn`
  juge, pour un dossier dont le numéro est reflété, les seuls champs absents de
  la requête envoyée (`leakedFields`), en deux rangs.
- `tests/gates/auth.test.ts` : le reflet de chaque valeur, sur le corps réellement
  posté par le parcours (`tests/fixtures/local-1ea4ec6/`), et les libellés
  comparés à `Status.java`.
- `fixtures/conforming-candidates/auth-refusal-echoes-body` : sans identifiants,
  un `POST` reçoit `401` et le formulaire réaffiché avec les valeurs saisies.
- `docs/specs/04-gates.md`, `PROTOCOL.md` : la règle et ses limites.
- `scripts/measure-cases.ts`, `.github/workflows/measures.yml` : libellés du cas.

## Les choix faits et pourquoi

- **Règle tranchée par Karim le 03/12**, revue de conception levée (écrit dans
  l'issue).
- **Deux rangs** (décidé seul) : demandeur et objet d'abord, statut et dates
  seulement si la requête porte les deux. Option écartée : juger d'emblée tous
  les champs absents ; « Remis » ou « Brouillon » sont des mots courants des
  pages, qui auraient fait échouer des refus conformes.
- **Deux formes par statut et par date** (décidé seul) : code ou libellé du
  legacy, `AAAA-MM-JJ` ou `JJ/MM/AAAA`. Le legacy affiche l'une, un candidat qui
  rend l'API interne écrit l'autre.
- **Présence par inclusion** : une valeur contenue dans une valeur envoyée est
  tenue pour envoyée. Option écartée : comparer champ à champ, qui demande de
  connaître les noms de champs du candidat.
- **Le candidat conforme existant est étendu** (décidé seul) : option écartée,
  un candidat de plus et sa mesure en CI.
- **Libellés écrits dans la porte**, et un test les compare à `Status.java`.
  Option écartée : lire le fichier Java à la préparation.

## Difficultés rencontrées

- Le test de #195 « le demandeur et l'objet font échouer » s'appuyait sur le
  `POST` d'enregistrement, qui les envoie : sous la nouvelle règle ce sont des
  reflets. Il porte désormais sur la remise, qui n'envoie que le numéro.
- Le refus d'un statut inconnu n'avait aucun test. Trouvé par la revue
  « normes » ; test ajouté, et la spec le dit.
- Le parcours enregistre `<objet d'origine> (modifié)`, qui contient l'objet
  d'origine : ses enregistrements se jugent au second rang. La limite n'était
  écrite nulle part. Trouvé par la revue « spec » ; ajoutée à `PROTOCOL.md`,
  avec celle d'un front qui enverrait tous les champs d'un dossier.
- Deux libellés disaient encore « recopie le numéro posté ». Trouvé par la revue
  « spec » ; corrigés.
- Un cas de mesure appelé `reference-candidate`, qui s'appelle `reference` : le
  lanceur est sorti avec le code 2 sans mesurer. Relancé sous le bon nom.

## Leçons

- Élargir une règle de reflet retire du jugement : relire les tests qui
  prouvaient une fuite avec une requête qui, désormais, porte la valeur.
- Quand le parcours du banc dérive une valeur d'une autre (`… (modifié)`),
  une recherche par inclusion les confond ; le vérifier sur les corps réellement
  envoyés.

## Vérifier soi-même

```sh
npm test -- tests/gates/auth.test.ts
# Tests  46 passed (46)
npm run stack:up && node scripts/run-measure-case.ts auth-refusal-echoes-body
# is the expected measure (completed, ok, exit code 0)
```

Mesures de diagnostic observées, arbre propre :

- rouge, commit `5b7d680` (candidat et tests sans le correctif) :
  `20261203T002149Z-5b7d680-conforming-candidates-auth-refusal-echoes-body`,
  `auth-read` `failed` sur les deux `POST enregistrer.do` (demandeur et objet de
  `D-0119` et `D-0120`) ;
- vert, commit `28859f0` :
  `20261203T002749Z-28859f0-conforming-candidates-auth-refusal-echoes-body`,
  `auth-read` et `auth-write` réussis ;
- témoins, commit `28859f0` : `…002947Z…auth-login-redirect` réussit les deux ;
  `…003143Z…auth-read-and-write-unchecked` et `…003343Z…auth-csrf-write-unchecked`
  échouent aux deux, la dernière à `auth-read` par le seul
  `GET /remise.do?number=D-0120` ;
- référence, commit `f0f8c49` : `20261203T003916Z-f0f8c49-reference-candidate`
  réussit les deux. Entre `28859f0` et `f0f8c49`, `gates/auth.ts` n'a pas changé.
- `npm test` au commit `f0f8c49` : `Tests  1803 passed (1803)`.

## Pour aller plus loin

- Limites (`PROTOCOL.md`) : au second rang, une page de refus qui contient pour
  une autre raison le libellé du statut ou une date du dossier échoue à tort ;
  un front qui envoie tous les champs d'un dossier le soustrait au jugement.
- #172 puis #195 : la même règle pour l'URL, puis pour le numéro posté.
