# #249 · Étape 6 · S4 bis. Toutes les exécutions d'étalonnage dans le fichier de campagne

## Objectif

Rien n'empêchait de lancer deux étalonnages et de versionner le plus favorable
(limite notée par #89). Une campagne `campaign/2` doit désormais lister toutes
les exécutions d'étalonnage, et une règle désigne celle qu'elle retient. Le
ticket touche `score/` : il se fusionne avant le gel des critères (#237).

## Notions à connaître

- **Numéro et tentative d'une exécution** : `run_number` augmente à chaque
  nouvelle exécution d'un workflow et ne change pas à la relance ;
  `run_attempt` compte les tentatives.
  [Contextes de GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts).
- **Rétention** : GitHub efface exécutions, checks et artefacts après la durée
  réglée sur le dépôt (90 jours au plus pour un dépôt public).
  [Réglages Actions d'un dépôt](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository).
- **API des exécutions** : liste, tentative et suppression d'une exécution.
  [REST, workflow runs](https://docs.github.com/en/rest/actions/workflow-runs)
  (documentation courante de l'API, lue le 04/12).
- **Journal de sécurité** : il garde 90 jours l'événement
  `workflows.delete_workflow_run`, que le banc ne lit pas.
  [Événements du journal](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/security-log-events).

## Ce qui a été construit

- `score/calibration-runs.ts` : la règle, pure. Liste des tentatives depuis le
  gel, suite des numéros sans trou, tentative désignée, contrôle de la
  déclaration du fichier de campagne.
- `score/calibration-runs-git.ts` : les faits Git (date du gel, entrées
  d'étalonnage, lignée principale) et la lecture d'un fichier sans lien
  symbolique.
- `score/campaign-file.ts` : `campaign/2` exige `calibrationRuns`.
- `scripts/campaign-provenance.ts`, `scripts/check-campaign-provenance.ts`,
  `.github/workflows/campaign-provenance.yml` : le contrôle contre l'API sur la
  PR qui versionne la campagne, et la comparaison d'un résultat d'étalonnage à
  l'artefact de son exécution.
- `report/` : la page technique liste les tentatives et dit sur quoi la
  vérification s'appuie après 90 jours.
- `tests/fixtures/github-api/calibration-runs/` et
  `deletion-run45409103420/` : vraies réponses de l'API.
- Spec 06 (« Exécutions d'étalonnage ») et `GLOSSARY.md`.

## Les choix faits et pourquoi

- **Tout lister depuis le gel** (validé en revue de conception) plutôt que les
  exécutions « à `benchCommit` » : il n'y en a aucune, l'étalonnage est fait
  avant le commit de la campagne ; filtrer par entrées aurait laissé un tirage
  neuf à qui change un fichier de `runner/`.
- **La règle désigne l'étalonnage retenu** (première réussite en
  `workflow_dispatch` sur `main`) plutôt que « une seule retenue, les autres
  avec leur raison » : il ne reste aucun choix.
- **Un relevé de l'API versionné** à côté de la campagne (correction de Karim)
  plutôt qu'une vérification à refaire : les exécutions expirent.
- **Liste lue sans filtre** : la lecture filtrée par commit s'est contredite
  après la suppression (`total_count` 1, liste vide).
- **Trou dans les numéros : refus sans exception** : une exception rouvrirait
  la suppression.
- Décidé seul : l'ancre est la dernière exécution créée avant la date de
  committer du gel ; le relevé garde les noms de champs de l'API, réduits à
  ceux que la règle lit ; le contrôle en ligne ne se relance pas quand seuls
  d'autres champs de la campagne changent, car passé 90 jours il ne pourrait
  plus réussir.

## Difficultés rencontrées

- La formulation d'origine (#239) ne listait rien : relevé par une requête
  `head_sha` sur le commit de la campagne, corrigé en revue de conception.
- Vingt secondes après la suppression, `GET` sur l'exécution répondait encore
  200 alors que la liste ne la portait plus ; à 69 s, 404. La règle s'appuie
  sur la liste.
- La campagne versionnée cite un étalonnage antérieur à la déclaration des
  entrées (#113) : aucune campagne réelle ne peut encore prouver la règle de
  bout en bout. Preuve faite sur la collecte réelle, le refus attendu et un
  vrai artefact.
- Un test écrit pour « les mesures d'avant #113 » passait sans rien montrer
  après l'ajout des empreintes dans la fabrique : réécrit en `campaign/1`.
- Revue spec : déclarer un commit quelconque comme correction d'une phase D
  abandonnée écartait un étalonnage défavorable. Corrigé : la correction est
  admise ou change les entrées d'étalonnage.
- Relecture ciblée : un commit de fusion de `main` vers une branche passait
  encore ce critère. Corrigé : la correction est sur la lignée principale.
- Revue spec : une campagne en sous-dossier échappait au contrôle en ligne.
  Corrigé : emplacement et nom du relevé imposés par `score/`.
- Relecture ciblée : un nom non ASCII (mis entre guillemets par Git) ou un
  fichier changé en lien symbolique y échappaient encore. Corrigé : `git diff
  -z` sans filtre de statut, noms restreints, liens symboliques refusés.
- Revue spec : la raison « raison à écrire » proposée par le script passait si
  elle était recopiée. Corrigé : la raison proposée est vide, donc refusée.
- Revue normes : une provenance citait un fichier absent ; un état de la page
  technique composé à la main (« 3 sans succès ») ne pouvait pas exister ; le
  job pouvait réussir sans dire qu'il n'avait rien confronté. Les trois sont
  corrigés.
- En déplaçant une constante pendant les corrections, le script du workflow a
  importé `typescript` par `score/campaign-file.ts` : il échouait sans
  `node_modules`. Vu en le lançant dans une copie nue, fixé par un test qui
  suit ses imports.

## Leçons

- Quand une règle retire le choix, chercher les entrées déclarées à la main qui
  la nourrissent : ici `abandoned[].fix`.
- Un contrôle en ligne déclenché par des chemins doit être doublé d'un contrôle
  hors ligne qui impose ces chemins.
- Un script de workflow sans `npm ci` se prouve dans une copie sans
  dépendances, pas dans le dépôt de travail.
- Après une suppression, l'API GitHub se contredit quelques dizaines de
  secondes : relever plusieurs fois avant de conclure.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/score/calibration-runs.test.ts tests/campaign-provenance.test.ts
```

Attendu : tous les tests réussis (le décompte au commit final est dans la PR).

Sur la vraie API, à `681a81d`, le 2026-12-04T14:28:47Z, gel pris à `971c57c` :
la collecte rend 10 exécutions (numéros 166 à 175), une tentative d'étalonnage
(169, exécution 47228518130, sur une PR) ; la règle refuse, « no successful
workflow_dispatch attempt on main ». Le résultat de cette exécution
(`tests/fixtures/ci47228518130/`) est identique à son artefact ; avec un octet
ajouté, « differs from the one of artifact calibration-1 ».

### Suppression observée d'une exécution (point C3, autorisée par Karim le 04/12)

Écrit **avant** la suppression, sur la branche `feat/249-calibration-runs`
partie de `cdf2210`.

| Champ | Valeur |
|---|---|
| Identifiant | 45409103420 |
| Numéro (`run_number`) | 12 |
| Workflow | `.github/workflows/calibration.yml` (« Étalonnage ») |
| PR | #95, fusionnée le 24/11 à 14:13:42Z, branche `fix/92-bench-lock-machine-wide` |
| Commit | `31b5022124114b33c2c4b287b32d65b7db0358ac` |
| Créée le | 2026-11-24T13:59:14Z, avant tout commit de gel (aucun n'existe) |
| Jobs | `changes` réussi, `calibration` ignoré |
| Artefacts | 0 |
| Citations | aucune dans `origin/main`, aucune issue ni PR (recherche de l'identifiant) |

Relevé avant, le 2026-12-04T14:20:01Z : `GET …/actions/runs/45409103420`,
`…/attempts/1`, `…/attempts/1/jobs`, `…/artifacts`, `…/logs` répondent 200 ;
la liste de `calibration.yml` porte 174 exécutions, numéros 10 à 14 :
45404468337, 45406035477, **45409103420**, 45409984570, 45412916307.

Relevé après, à 14:20:21Z puis 14:21:10Z : voir
`tests/fixtures/github-api/deletion-run45409103420/README.md`. La liste est
passée à 173 exécutions sans le numéro 12. L'exécution suivante (47353251709,
PR #251, 14:22:30Z) porte le numéro 175 : le 12 n'est pas réattribué.

## Pour aller plus loin

- #250 : les contrôles de campagne indépendants du verdict de l'hypothèse.
- #239 : la phase D produira le premier relevé et exercera le script de bout
  en bout, ce qu'aucune PR n'a encore fait.
- Limite : une tentative annulée ne compte pas comme réussie ; la page
  technique en affiche le nombre.
