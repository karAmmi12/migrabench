# #97 · Provenance des mesures comptées

## Objectif

Une mesure comptée versionnée sous `results/counted/` doit prouver qu'elle vient
d'une vraie exécution de CI, sur le bon commit, dont le job de mesure a réussi.
Avant le ticket, rien ne le vérifiait : `environment.ciRun` était écrit mais
jamais relu, et une mesure faite en local pouvait être versionnée. Le ticket
fait citer l'exécution par la mesure, la vérifie par l'API GitHub quand une PR
ajoute une mesure, et refuse `--counted` hors CI.

## Notions à connaître

- **Exécution et tentative de workflow** : une exécution (`runId`) a une ou
  plusieurs tentatives (`attempt`, relances) ; l'API les lit par
  `actions/runs/<id>/attempts/<n>`. Source : documentation officielle de l'API
  REST « Workflow runs » (https://docs.github.com/en/rest/actions/workflow-runs).
- **Jobs d'une exécution** : `.../jobs` liste les jobs et leur `conclusion`. Depuis
  #163, `measures` est un job agrégat qui réussit seulement si chaque groupe
  `measures / <groupe>` a réussi. Source : https://docs.github.com/en/rest/actions/workflow-jobs
- **Artefacts et expiration** : un artefact expire (ici 7 jours, `retention-days:
  7`) ; la mesure, elle, reste versionnée. Source : https://docs.github.com/en/rest/actions/artifacts
- **`gh api`** : sort en erreur sur toute réponse non 2xx ; seul `HTTP 404` dit que
  l'objet n'existe pas. Source : https://cli.github.com/manual/gh_api
- **Contrôle non évaluable** : un contrôle qui n'a rien pu examiner échoue au lieu
  de passer (règles de preuve de `CLAUDE.md`).

## Ce qui a été construit

- `scripts/counted-provenance.ts` : `checkRunProvenance` (dépôt, workflow, événement,
  branche, commit, statut, tentative, fenêtre de temps, job `measures` réussi),
  contrôles hors ligne `ciRunProblems` et `measureIdProblems`, `checkCountedProvenance`
  (deux requêtes par dossier), `ProvenanceUnavailable`, `ghApi`.
- `scripts/check-counted-provenance.ts` et `.github/workflows/counted-provenance.yml` :
  la CLI et le workflow qui la lancent sur une PR qui ajoute ou modifie un dossier
  sous `results/counted/`.
- `runner/counted.ts`, `runner/measure.ts` : condition `not-in-ci` de `--counted`.
- `tests/counted-provenance.test.ts`, `tests/runner/*` : tests sur de vraies réponses
  de l'API et leurs variantes négatives.
- `tests/fixtures/github-api/` : réponses réelles (exécutions, jobs, artefacts avant
  et après expiration) et leur README (commandes, provenance).
- `docs/specs/03-candidate-runner.md`, `docs/PLAN.md` : l'écart « `--counted` refusé
  hors CI » et sa raison.

## Les choix faits et pourquoi

- **Provenance = identifiant d'exécution + commit, sans empreinte d'artefact**
  (décision de Karim, cas 2) : l'artefact contient `measure.json`, d'où une référence
  circulaire, et il expire alors que la mesure reste. Option écartée : citer le
  `digest` de l'artefact.
- **Une seule interrogation de l'API, à l'ajout d'un dossier** (cas 4) plutôt qu'à
  chaque test : les tests restent hors ligne ; seul le workflow de PR appelle l'API.
- **API indisponible = le contrôle échoue**, avec un message clair (cas 4) : jamais
  de mesure validée sans vérification. Une 404 est un manquement distinct.
- **`--counted` refusé hors CI** (cas 7) : la provenance n'est vérifiable que pour
  une exécution de CI. Les mesures de diagnostic locales restent possibles. Écart
  écrit dans la spec 03.
- **Le job nommé `measures` doit être `success`** : valable avant et après #163
  (job unique, puis agrégat).
- **Décidé seul : `measureId` doit égaler le nom du dossier** (contrôle hors ligne),
  pour qu'une mesure copiée dans un autre dossier ne passe pas.
- **Décidé seul : `result-check.ts` non modifié**, pour ne pas déclencher « Mesures »
  (#189) ; les contrôles de provenance vivent dans `scripts/`.

## Difficultés rencontrées

- **Mauvais artefact pour le relevé avant/après** : j'avais choisi l'exécution
  45630451023, dont l'artefact expire à 14:17Z, pas 13:43Z comme supposé. Trouvé en
  lisant `expires_at` ; relevé refait sur 45624689673 et ancien fichier supprimé.
- **Relevé après expiration vide** : le relevé automatique a écrit un fichier de
  0 octet. Refait à la main sur la vraie API (13:50:45 UTC) : la liste est vide
  (`total_count` 0), l'artefact n'est pas listé avec `expired: true`.
- **Message de job entre guillemets** : le premier test attendait `job measures
  concluded failure`, le message contient `"failure"`. Test aligné.
- **`GITHUB_ACTIONS` hérité en CI** aurait faussé les tests du refus de `--counted` :
  le harnais le retire de l'environnement par défaut.
- **Vitest refusé hors verrou, verrou tenu par l'étalonnage de #100** : attente en
  arrière-plan de `npm test -- <fichier>`, sans contourner.
- **Revue Spec : contrôle manquant** : `measureId` n'était pas comparé au nom du
  dossier. Ajouté (rouge puis vert) dans le commit 3c88e66.
- **Revue Normes : smells** (type `CiRun` anonyme, imbrications de casts, noms
  `expect`/`found` trompeurs) : corrigés dans 3c88e66.

## Leçons

- Un relevé automatique se relit : un fichier de 0 octet ressemble à un succès. Lire
  le fichier avant de s'en servir comme fixture.
- Avant de citer une heure d'expiration, la lire dans la réponse (`expires_at`).
- Un contrôle en ligne a besoin de son cas « je n'ai pas pu vérifier », distinct de
  « la vérification a échoué ».
- Garder le contrôle hors du fichier qui déclenche un job coûteux évite une
  dépense de CI sans rapport.

## Vérifier soi-même

```sh
npm test -- tests/counted-provenance.test.ts
```

Résultat observé au commit 90ff366, arbre propre : `Tests 30 passed (30)`.

```sh
gh api repos/karAmmi12/migrabench/actions/runs/45624689673/artifacts
```

Résultat observé le 2026-12-02 à 13:50 UTC : `{"total_count":0,"artifacts":[]}`.

## Pour aller plus loin

- Lever la limite de #96 (liens de CI du plan de test non vérifiés) en réutilisant
  `scripts/counted-provenance.ts`.
- Deux mesures déjà versionnées (exécution 45624689673, job `measures` en échec)
  échoueraient à la règle du job si elles étaient ajoutées aujourd'hui : le contrôle
  n'est pas rétroactif.
- Les exigences `status`, `run_attempt` et `updated_at` vont au-delà du ticket ;
  le contrôle porte aussi sur les dossiers modifiés, en tension avec « une mesure ne
  se retire jamais ».
