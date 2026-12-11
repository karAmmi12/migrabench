# #239 · Étape 6 · S7. Phase D : la mesure de la campagne

## Objectif

Les dix runs de la phase C étaient versionnés, mais aucun n'avait été mesuré
en compté. La phase D les mesure au même commit du banc que cinq références,
dans un ordre écrit avant le premier lancement. Elle rassemble ensuite tout
dans un fichier de campagne que le score recontrôle, et régénère le rapport
avec le profil de chaque outil.

## Notions à connaître

- **Fichier de campagne `campaign/2`** : il cite le commit de gel des
  critères, les corrections admises, l'étalonnage, les cinq références et les
  relances. Le score le confronte aux mesures versionnées et refuse tout
  écart. Source de référence : spec de l'étape 6, « Les quatre phases »
  (`docs/specs/06-campagne-as-is.md`), et `score/campaign-file.ts`.
- **Tentative d'étalonnage et exécution du workflow** : chaque PR crée une
  exécution d'« Étalonnage », mais ses jobs sont ignorés (`skipped`) quand la
  PR ne touche rien de ce qui fait les relevés. Seule une tentative dont un
  job de relevé a tourné est une tentative d'étalonnage. Source de
  référence : spec de l'étape 6, « Exécutions d'étalonnage (#249) ».
- **Limite de jobs simultanés** : 40 jobs sur les runners standards pour un
  plan Pro ; au-delà, un job attend en file.
  [Documentation GitHub, « Actions limits »](https://docs.github.com/en/actions/reference/limits).
- **`created_at` et `started_at` d'un job** : la création et le démarrage
  réel d'un job, rendus par l'API.
  [Documentation GitHub, « REST API endpoints for workflow jobs »](https://docs.github.com/en/rest/actions/workflow-jobs).

## Ce qui a été construit

- Étapes 1 et 2, par les PR #298 et #299 : les bases npm et Maven refigées le
  2026-12-11, le legacy remesuré
  (`results/legacy-audit/20261211T151657Z-ea6bf5e/`), et l'étalonnage
  `results/calibration/20261211T163455Z-b6282fe-ci48826274980.1-1.json`.
- `results/counted/` : les quinze mesures à `fcd6236`, une par exécution de
  l'étape 3 (48835057672 à 48838287618), copiées de leurs artefacts.
- `results/campaigns/20261211-fcd6236-as-is.json` : le fichier de campagne. À
  côté de lui, `.launches.json`, le journal du lanceur copié tel quel, et
  `.calibration-runs.json`, le relevé produit par l'exécution 48872751841.
- `results/configurations/*.json` : le champ `campaign`, absent jusqu'à la
  phase D. Les cinq runs de chaque configuration y étaient déjà.
- `report/report.json` : la campagne AS-IS, les deux configurations et
  `"statements": "as-is"`.
- `report/launch-queue.ts` : l'attente de chaque lancement, recalculée depuis
  le journal, affichée dans les limites de la page publique et dans un tableau
  de la page technique.
- `site/` : les pages régénérées.
- `tests/score/as-is-campaign.test.ts` : l'ordre du kit, l'espacement, une
  mesure par lancement, les numéros d'exécution sans trou, les bases du même
  jour. `tests/report/demonstration.ts` : le rapport de démonstration, dont
  partent les tests écrits avant la campagne.
- `evidence.json`, à côté des mesures des runs 01 et 02 d'Antigravity : un
  extrait des journaux de CI qui montre la cause des scénarios échoués ou non
  atteints, avec sa provenance (exécution, job, artefact, lignes, date de
  lecture). Le score ne le lit pas.

## Les choix faits et pourquoi

- **Seule l'exécution n° 239 est dans `calibrationRuns`**, plutôt que les
  n° 196 à 241 avec un statut « abandonnée » : la spec ne liste que les
  tentatives qui ont étalonné, et le score refuse les autres. Décision de
  Karim du 11/12 : le fichier porte en plus une note, `notes.runsWithoutCalibration`,
  qui nomme les 45 numéros sans étalonnage et leur raison. Le relevé versionné
  les contient tous.
- **Les observations vont dans un champ `notes`**, plutôt que dans un champ
  du format : `score/` est gelé et n'en prévoit aucun. Le score ne lit pas ce
  champ, donc il ne change aucun verdict.
- **Le rapport recalcule la file d'attente depuis le journal**, plutôt que de
  recopier la phrase du fichier de campagne : il refuse une note dont les
  chiffres diffèrent du journal. Aucun chiffre de la page n'est tapé.
- **Une observation, sans conclusion** : la page donne les attentes et ne dit
  rien de leur effet sur les mesures. Aucune recommandation d'outil n'est
  ajoutée.
- **La description du rapport est un paramètre de `loadReportInputs`**,
  plutôt qu'une réécriture des tests de la démonstration : leurs valeurs
  attendues viennent de mesures réelles, qui restent versionnées.

## Difficultés rencontrées

- **La liste des étalonnages demandée était refusée par le score**
  (« which the snapshot does not have »). Cause : 45 des 46 exécutions depuis
  le gel n'ont rien étalonné. Le travail s'est arrêté pour poser la question à
  Karim, avant toute PR.
- **Le rapport refusait les configurations** (« names no campaign », puis
  « differs from its last commit ») : le champ `campaign` manquait, et le
  score lit l'historique Git de la déclaration. Il a fallu committer les
  configurations avant de générer le rapport.
- **Les tests du rapport supposaient que `report/report.json` décrit la
  démonstration**, et ceux des campagnes lisaient tout fichier `.json` de
  `results/campaigns/` comme une campagne. Les premiers chargent maintenant la
  démonstration par son nom, les seconds écartent le relevé et le journal.
- **Une borne recopiée était fausse d'une seconde** : la demande disait 11 à
  24 s d'attente pour les rangs 1 à 7, le journal donne 12 à 24 s. Le chiffre
  écrit est celui du journal.

## Leçons

- **Vérifier une consigne contre l'outil qui la jugera, avant de l'écrire** :
  l'essai des 45 exécutions « abandonnées » contre le score a montré le refus
  en une commande.
- **Un chiffre reçu se relit à sa source** : l'écart d'une seconde ne se
  voyait qu'en recalculant depuis le journal.
- **Un test ne suppose pas que le fichier « courant » reste le même** : les
  tests du rapport lisaient `report/report.json` en attendant la
  démonstration, comme ceux de #275 attendaient `runs: []`.
- **L'espacement des lancements n'est pas celui des démarrages** : avec la
  file d'attente, deux démarrages se suivent à 54 s, alors que deux lancements
  sont toujours à plus de 73 s.

## Vérifier soi-même

Résultats observés à `dae5d2f`, arbre propre.

```sh
npm test -- tests/score/as-is-campaign.test.ts tests/score/versioned-campaign.test.ts tests/report
```

Tous les tests passent : l'ordre, le commit unique, la campagne recontrôlée
par le score et les pages identiques à celles du générateur.

```sh
npm run migrabench -- report && git status --short
```

Les quatre pages sont listées, et `git status` n'affiche rien.

```sh
git diff --stat fcd6236 -- gates oracle score fixtures/legacy-app prompts/as-is
```

Aucune sortie : aucun chemin gelé ne change.

## Pour aller plus loin

- #240 : le critère de la page publique, sur cette campagne.
- #241 : aucune recommandation de `docs/guide/migrer.md` ne s'appuie encore
  sur les mesures de la campagne.
- Limite connue : le score ne contrôle ni l'ordre des lancements ni le champ
  `notes`. Un test et le rapport le font.
- Limite connue : le lien entre la file d'attente et les mesures n'est pas
  étudié.
