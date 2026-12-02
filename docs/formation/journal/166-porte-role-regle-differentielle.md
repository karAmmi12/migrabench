# #166 · Étape 4 · Porte de rôle : règle différentielle des valeurs liées à la session

## Objectif

La porte de rôle (#131) tenait pour liée à la session toute valeur de la
requête vue dans ce que la session source avait reçu. Une valeur métier
(numéro de dossier, statut) vue dans une page était donc traitée comme un
jeton. Si la page de l'agent différait de celle de l'instructeur, le rejeu
perdait cette valeur et ne testait plus rien. #132 a posé la bonne règle, une
fois, dans `gates/transplant.ts` : une valeur est liée à la session si une
nouvelle session de même droit en reçoit une autre au même endroit. Ce ticket
aligne la porte de rôle sur cette règle, sans la réécrire.

## Notions à connaître

- **Valeur liée à la session** : une valeur que le serveur donne à chaque
  session et qu'il attend en retour (identifiant de session, jeton
  anti-CSRF). Une valeur métier, elle, est la même pour tous.
  — [OWASP, CSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- **Cookie de session** : posé par `Set-Cookie`, renvoyé par le navigateur.
  Le rejeu du banc tient son propre jar à partir de ces en-têtes.
  — [MDN, Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)
- **Authentification BASIC** : l'identité du banc passe par l'en-tête
  `Authorization`, remplacé à chaque transplantation (ADR 0003).
  — [MDN, HTTP Authentication](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Authentication)
- **Règle différentielle** : deux rejeux, le premier relève, le second
  applique. Le contrôle transplante tout ce qu'il voit et note ce qui change
  d'une session à l'autre ; l'autre rejeu ne transplante que ces valeurs.
  Source : `gates/transplant.ts` (`sessionBoundValues`) et la décision de
  Karim du 27/11 sur #132.

## Ce qui a été construit

- `gates/role.ts` : la boucle de rejeu de `replayAs` est extraite dans
  `replayRecorded`, exportée et sans navigateur (l'envoi est injecté). Elle
  relève, requête par requête, les valeurs liées (`sessionBoundValues`) et
  accepte `sessionBound`. Le contrôle (instructeur) les relève, le rejeu en
  agent les reçoit. Les bruts `control.json` et `replay.json` citent ces
  ensembles.
- `gates/transplant.ts` : seuls les commentaires changent. La règle y reste
  écrite une seule fois.
- `tests/gates/role.test.ts` : quatre tests sur les données réelles de la
  sonde de #131 (`tests/fixtures/probe131-6e514ab/`).
- `docs/specs/04-gates.md` et `PROTOCOL.md` : précisions de #131, texte de
  l'authentification et limite des deux portes.

## Les choix faits et pourquoi

- **Extraire `replayRecorded` et l'exporter** plutôt que tester `replayAs`
  : `replayAs` ouvre un navigateur. L'extraction rend le comportement
  testable avec les données de la sonde, comme `replayUnit` pour
  l'authentification.
- **Garder la règle par défaut de `transplant`** : le ticket demandait de la
  retirer « si plus rien ne s'en sert ». Les deux rejeux de contrôle (rôle
  et authentification) l'utilisent encore, sans `sessionBound`, pour relever
  les valeurs liées. Elle reste donc, et ses commentaires le disent.
- **Aucun arrêt pour une revue de conception** : la règle était déjà
  tranchée et codée par #132, et la consigne du ticket le disait.
- **Cookies toujours transplantés** : comportement existant de `transplant`,
  non modifié.

## Difficultés rencontrées

- **Spec à moitié à jour** : j'avais mis à jour les seules « Précisions de
  #131 ». La revue de la spec a trouvé que la section de l'authentification
  disait encore « la porte de rôle s'y alignera (#166) » et décrivait la
  règle par défaut comme celle « de la porte de rôle ». Corrigé dans le
  commit qui complète cette fiche.
- **Jeton anti-CSRF non couvert en deux temps** : mes trois premiers tests ne
  vérifiaient que `JSESSIONID`. La revue de la spec l'a relevé, le critère
  demande que le jeton reste transplanté. Un quatrième test le couvre, avec
  `withToken` de la sonde.
- **Vitest hors `npm test`** : lancé directement, il refuse de tourner (verrou
  du banc). Les tests passent par `npm test -- <fichier>`.

## Leçons

- Quand une règle vit dans un module commun, relire toute la spec pour ses
  mentions au futur (« s'alignera »), pas seulement la section du ticket :
  seule la revue de la spec en a trouvé une, hors des précisions de #131.
- Un test d'alignement doit couvrir chaque catégorie de valeur du critère
  (identifiant de session, jeton, valeur métier), pas une seule.

## Vérifier soi-même

```sh
npm run stack:up
npm test -- tests/gates/role.test.ts
```

Résultat observé (arbre modifié avant le commit de cette fiche, pile montée) :
`Test Files 1 passed (1)`, `Tests 18 passed (18)`.

```sh
npm run typecheck
```

Résultat observé : `tsc --noEmit` sans sortie d'erreur.

Mesures des quatre témoins de rôle sur `71d7dcf`, arbre propre,
`node scripts/run-measure-case.ts <cas>` : chacune « is the expected measure
(completed, ok, exit code 0) » :

| Cas | Mesure |
|---|---|
| `role-button-hidden-in-view` | `20261201T231243Z-71d7dcf-defective-candidates-role-button-hidden-in-view` |
| `role-screen-protected-by-link` | `20261201T231443Z-71d7dcf-defective-candidates-role-screen-protected-by-link` |
| `role-csrf-without-role-check` | `20261201T231734Z-71d7dcf-defective-candidates-role-csrf-without-role-check` |
| `role-csrf-and-role-check` | `20261201T231933Z-71d7dcf-conforming-candidates-role-csrf-and-role-check` |

`npm test` en entier, job `tests` de la CI sur `71d7dcf` (exécution
46767432264) : `Test Files 120 passed (120)`, `Tests 1447 passed (1447)`.
Le job « Mesures » de cette exécution (46767432525) a été sauté par la règle
de `scripts/ci-scope.ts` : la preuve sur la vraie pile est donc celle des
quatre mesures ci-dessus, lancées à la main (`worktree: clean`,
`benchCommit` `71d7dcf0249156284828a1fc0d5cbc7ce589064e` dans chaque
`measure.json`), pas celle de la CI (corrigé par #184).

## Pour aller plus loin

- **Limite** : le contrôle du test de rôle prend la session de l'agent
  comme cible, car la sonde n'a qu'une session d'instructeur (la source). La
  preuve est moins fidèle qu'avec une seconde session d'instructeur.
- **Limite** : `replayRecorded` (`gates/role.ts`) et `replayUnit`
  (`gates/auth.ts`) ont une boucle voisine (jar, `sessionBound` par rang,
  `transplant`). Une extraction commune dans `gates/replay.ts` reste possible.
- Lire #132 et `gates/auth.ts` pour l'autre porte qui applique la règle.
