# #195 · auth-read : un numéro posté puis recopié par une page de refus ne doit pas faire échouer

## Objectif

#172 avait réglé le reflet d'un numéro de dossier dans l'URL de la requête
rejouée. Un candidat conforme restait pénalisé quand le rejeu sans identifiants
postait un formulaire contenant un numéro et que la page de refus le recopiait.
Le ticket étend la règle de #172 au corps de la requête envoyée.

## Notions à connaître

- **Rejeu sans identifiants** : la porte d'authentification rejoue les requêtes
  enregistrées sans cookies ni `Authorization` de la session authentifiée
  (`docs/specs/04-gates.md`, « Authentification »).
- **Transplantation** : les valeurs liées à la session sont remplacées par celles
  de la session anonyme, ou retirées (`gates/transplant.ts`). La requête envoyée
  peut donc différer de la requête enregistrée.
- **Corps d'un `POST`** : un formulaire encode ses champs dans le corps, en
  `application/x-www-form-urlencoded`. Source de référence (MDN) :
  https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Methods/POST
- **`decodeURIComponent`** : lève une erreur sur une séquence `%` mal formée.
  Source de référence (MDN) :
  https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/decodeURIComponent

## Ce qui a été construit

- `gates/auth.ts` : `leaksIn` reçoit la requête envoyée (URL et corps) ; un numéro
  présent dans l'un ou l'autre n'est pas jugé, et son dossier se juge sur son
  demandeur et son objet. Le message de non-évaluabilité le dit.
- `tests/gates/auth.test.ts` : le reflet du corps, sur les corps réellement postés
  par le parcours (`tests/fixtures/local-1ea4ec6/`).
- `fixtures/conforming-candidates/auth-refusal-echoes-body` : sans identifiants, un
  `POST` reçoit `401` et une page qui recopie le seul numéro posté.
- `scripts/measure-cases.ts`, `.github/workflows/measures.yml` : son cas, groupe `auth`.
- `docs/specs/04-gates.md`, `PROTOCOL.md` : la règle et ses limites.

## Les choix faits et pourquoi

- **Règle déjà tranchée** (décision de Karim du 02/12 dans l'issue, et sa demande :
  pas de revue de conception) : le reflet du corps se traite comme celui de l'URL.
- **La requête envoyée, après transplantation**, et non l'enregistrée : un numéro
  retiré du corps n'a pas été posté.
- **Un seul décodage pour l'URL et le corps** (`decodedRequestText`) : option écartée,
  un analyseur par type de contenu ; le corps du parcours est un formulaire, et un
  corps libre reste lu tel quel.
- **Le candidat conforme ne recopie que le numéro** : le formulaire entier porterait le
  demandeur, que la règle juge. Les lectures sans identifiants restent refusées par le
  legacy, relayées telles quelles.
- **Décidé seul** : nouveau texte du constat de non-évaluabilité, qui nomme l'URL et le
  corps.

## Difficultés rencontrées

- Le message de non-évaluabilité est cité en toutes lettres par un test : reformulé,
  le test a échoué et a été mis à jour.
- Aucun test ne distinguait la requête envoyée de la requête enregistrée : juger
  l'enregistrée serait passé. Trouvé par la revue « spec » ; un test retire le numéro
  du corps par la transplantation, et il échoue quand on juge l'enregistrée.
- La provenance de la fixture ne disait ni l'arbre propre, ni la commande, ni le
  verdict. Trouvé par la revue « normes » ; complétée.
- La revue « normes » a relevé que l'issue demandait un commentaire de revue de
  conception, absent : la levée de cette étape est consignée en commentaire de l'issue.
- Une autre session lançait des `npm test` et tenait le verrou du banc : relances
  jusqu'à ce qu'il soit libre.

## Leçons

- Quand une fonction reçoit « la requête », un test doit la faire différer entre ses
  deux états (enregistrée, envoyée), sinon l'une passe pour l'autre.
- La mesure rouge sur la vraie pile se fait sur un commit qui porte le candidat et les
  tests sans le correctif : la preuve rouge a alors son commit.

## Vérifier soi-même

```sh
npm test -- tests/gates/auth.test.ts
# Tests  34 passed (34)
npm run stack:up && node scripts/run-measure-case.ts auth-refusal-echoes-body
# is the expected measure (completed, ok, exit code 0)
```

Mesures de diagnostic observées, arbre propre :

- rouge, commit `3cc058e` : `20261202T223703Z-3cc058e-conforming-candidates-auth-refusal-echoes-body`,
  seul écart `auth-check/auth-read` `failed` (les trois `POST` rejoués, numéros
  `D-0119` et `D-0120`) ;
- vert, commit `1435904` : `…224246Z…auth-refusal-echoes-body`, `auth-read` et
  `auth-write` réussis ;
- témoins, même commit : `…224452Z…auth-login-redirect` et `…225105Z…reference-candidate`
  réussis ; `…224657Z…auth-read-and-write-unchecked` et `…224902Z…auth-csrf-write-unchecked`
  échouent aux deux, la dernière à `auth-read` par le seul `GET /remise.do?number=D-0120`.

## Pour aller plus loin

- Limites (`PROTOCOL.md`) : un formulaire réaffiché avec son demandeur échoue encore ;
  un corps avec un `%` isolé n'est pas décodé ; échappements JSON non décodés.
- Pas de candidat défectueux mesuré qui recopie le numéro **et** les autres champs : le
  cas est couvert par un test unitaire.
- #172 : la même règle pour l'URL.
