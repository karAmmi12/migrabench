# Rétro de l'étape 6 · Campagne AS-IS et publication

Période : du 03/12 à 18:07 (fusion de la PR #230, clôture de l'étape 5) au
14/12 à 00:11 (fusion de la PR #307, page d'accueil du site). Heures de
Paris. Tickets de l'étape : les quinze du découpage de la spec 06 (#233 à
#243, #249, #250, #256 et #262), plus #89 et #206, que la spec range dans la
phase A. 16 sont fermés ; #242 (lecture non technique) reste ouverte, comme
#232, le parent. Tickets nés pendant l'étape, tous fermés : #275, #279, #281,
#286, #293, #294 et #297. #118 a été fusionné au début de la période (PR
#231) mais appartient à la clôture de l'étape 5 : il n'entre pas dans les
comptes de tickets et de PR, mais ses exécutions de CI sont dans la fenêtre
relevée.

Sources des chiffres :
- **PR** : `gh pr list --state all`, relevé le 14/12. 53 PR de #244 à #307,
  toutes fusionnées.
- **CI** : toutes les exécutions créées entre le 03/12 à 17:07:00 et le
  13/12 à 23:11:00 (UTC), soit 988 exécutions et 1 495 jobs non ignorés,
  relevées le 14/12 par `gh api …/actions/runs` puis `…/runs/<id>/jobs`.
  Une durée est `completed_at − started_at` d'un job : une durée réelle, pas
  des minutes facturées. Les jobs parallèles s'additionnent : c'est du temps
  de runner, pas une durée d'attente.
- **Fiches** : les 27 fiches de l'étape dans `docs/formation/journal/`, de
  [#233](../journal/233-configuration-2-modele-substitue.md) à
  [#242](../journal/242-questions-lecture-non-technique.md).
- **Revues de conception** : les commentaires des issues, avec leur heure.
- **Le reste** : la spec 06 et ses modifications datées, les ADR 0012 à 0015,
  les PR citées, le fichier de campagne
  `results/campaigns/20261211-fcd6236-as-is.json` et son journal de
  lancements.

## Ce qui a marché

- **Le critère de fin de l'étape est tenu, et celui du jalon 6 bis aussi.**
  - Deux outils sont mesurés, cinq runs chacun : Claude Code avec
    `claude-sonnet-5-5` et Antigravity CLI avec `gemini-3.5-flash-lite`.
    Codex CLI est branché et annoncé comme non mesuré (ADR 0014). Leurs
    profils sont générés depuis la campagne
    `results/campaigns/20261211-fcd6236-as-is.json`, au commit du banc
    `fcd6236`.
  - La page publique et le guide v1 sont en ligne depuis le 13/12, par
    GitHub Pages activé par Karim. Les quatre pages servies sont identiques à
    l'octet à `site/` au commit `0b6024b` (commentaire de clôture de #243).
- **Les quatre phases ont tenu sans relance.**
  - **Phase C** : dix runs du 09/12 à 00:15 au 10/12 à 12:33, chacun par sa
    PR fusionnée en merge commit. Aucune interruption, aucune panne du banc,
    aucune substitution, aucun arrêt au plafond. Source :
    [fiche #238](../journal/238-phase-c-runs-agents.md).
  - **Phase D** : quinze lancements au même commit `fcd6236`, du 11/12 à
    18:20 à 18:37, dans l'ordre écrit dans le kit. `remeasured` et
    `abandoned` sont vides dans le fichier de campagne. Source :
    [fiche #239](../journal/239-phase-d-mesure-campagne.md).
- **Le gel a gardé les critères hors de portée des résultats.** Le commit de
  gel `e86130b` a précédé tout candidat. Depuis, deux corrections admises
  seulement ont changé un chemin gelé, toutes deux avant le premier run
  (#270 et #272, listées dans `admittedFixes`). `git diff fcd6236 -- gates
  oracle score fixtures/legacy-app prompts/as-is` ne sort rien.
- **La revue de conception avant le code, sur chaque ticket de verdict.**
  #233, #234, #235, #236, #237, #240 (deux fois), #241, #249, #250 et #256
  ont publié leurs cas non tranchés dans l'issue avant la première ligne de
  code. Elles ont attrapé avant le code :
  - **une liste vide** : « les exécutions lancées à `benchCommit` » n'en
    listait aucune, l'étalonnage étant toujours fait avant (#249) ;
  - **un tri par la panne** : sans budget, l'opérateur pouvait lire la
    sortie de l'agent puis provoquer une panne, ce qui aurait servi de tri.
    D'où un seul budget de relance par configuration (#250, décision de
    Karim du 04/12) ;
  - **un run de contrôle joué sur le mauvais kit** : celui de Claude Code
    derrière la passerelle avait tourné sur le kit d'essai. Le plafond se
    serait calculé dessus (#237, G1, puis #262) ;
  - **un lecteur manquant** : le lecteur de coût d'Antigravity n'était pas
    là au gel. Trouvé en lisant `READERS` à la revue de #240 (voir « Ce qui a
    coincé »).
- **Les sondes sans quota ont répondu aux questions de conception.** Un faux
  modèle derrière la passerelle a montré modèle et effort dans les requêtes
  des deux outils avant la revue de #256. Une sonde hors réseau avec une clé
  factice a donné le vrai format d'Antigravity sans secret ni quota (#235).
  Source : fiches [#256](../journal/256-passerelle-claude-code-antigravity.md)
  et [#235](../journal/235-adaptateur-antigravity-cli.md), « Leçons ».
- **Les faits sur les outils sont venus de mesures, pas de leurs journaux.**
  - Le sens de `input_tokens` chez Codex s'est tranché sur le journal
    d'Ollama, identique à la passerelle pour 1 521 requêtes sur 1 521 (#236).
  - Le zéro omis de `cachedContentTokenCount` s'est tranché sur le `.proto`
    de Google et le format JSON de proto3 (#235).
  - Le carnet de Karim notait 4 réponses 503 en phase C. Les journaux
    versionnés en contiennent 13, sur trois runs (#238).
- **Les revues séparées (spec et normes) ont trouvé des contournements que la
  conception n'avait pas vus**, surtout sur la passerelle et `agent-run` :
  - une requête hostile faisait tomber la passerelle, et sa chute valait une
    relance (#256) ;
  - un corps qui portait `model` et `Model` passait la vérification, alors
    qu'Ollama lit les noms sans la casse (#236) ;
  - une erreur 500 provoquée par l'agent valait une panne du banc, donc une
    relance (#236) ;
  - un Ctrl-C suivi d'un `docker rm` trop lent devenait une panne sans
    plafond de relance (#234) ;
  - un « 429 » seul suffisait à passer pour une limite d'usage (#235).

## Ce qui a coincé

### Les revues de Gemini, en plusieurs tours

Neuf tours de revue de Gemini (agy) sur quatre PR, dont deux relues après
leur fusion :

| PR relue | Tours | Ce qui a suivi |
|---|---|---|
| #271, page publique v1 (fusionnée le 07/12) | revue, puis relecture ciblée et dernière relecture de #287 | #286, PR #287 (du 09/12 à 18:38 au 09/12 à 23:58) |
| #284, guide v1 (fusionnée le 09/12) | revue externe, puis relecture ciblée et dernière relecture de #295 | #294, PR #295 (16 commits, du 10/12 à 15:35 au 11/12 à 21:19) |
| #296, lanceur de la phase D | revue sur `3a339d8`, relecture sur `3bd0b69`, avant la fusion | quatre points reportés dans #297 |
| #302, contenu mesuré du guide | relecture externe sur `6224845`, aucun bloquant, avant la fusion | corrigée dans la même PR |

- **Chaque relecture ciblée a ouvert des points nouveaux.** Sur #295, elle a
  trouvé neuf points, dont deux bloquants, et la dernière relecture deux
  remarques de plus. `CLAUDE.md` veut que la relecture ciblée porte sur les
  seuls bloquants. Ici elle a servi de nouvelle revue, et chaque tour en a
  appelé un autre.
- **Les contournements revenaient par la même porte.** Sur le contrôle du
  texte du guide, chaque tour a trouvé une variante :
  - d'abord le Markdown brut au lieu du texte rendu ;
  - puis l'ordre gras/liens ;
  - puis des catégories Unicode (`\p{Cc}`, `\p{Mn}`) ;
  - puis U+3164, une lettre invisible.

  La première correction ne fermait que les exemples cités. Source :
  [fiche #294](../journal/294-guide-revue-externe-284.md), « Leçons ».
- **Le résumé d'une revue ne suffit pas.** L'issue #286 a d'abord reçu
  « bloquants 1 à 4 » sans leur texte. La session a dû réécrire une lecture
  de chacun avant le code
  ([fiche #286](../journal/286-revue-page-publique-arrets.md)). L'étape 5
  demandait de coller la revue d'agy telle quelle dans l'issue : ce n'était
  pas encore le cas pour la première.
- **Coût** : non relevé en temps de session ni en quota. Visible seulement
  dans la durée de vie des PR ci-dessus, et dans le fait que #295 ne pouvait
  de toute façon pas fusionner avant la phase D.

### Une fusion faite avant une correction

Plusieurs PR ont été fusionnées avant leur revue, et la revue a ouvert un
ticket de correction :
- **Le gel `e86130b` (#237, PR #269) est passé sans le lecteur de coût
  d'Antigravity**, prévu dans #235 avant le gel. La page aurait affiché tous
  ses jetons « non mesuré ». Trouvé à la revue de conception de #240, résolu
  par une correction admise après le gel (PR #270, 07/12, aucun candidat
  n'existait encore). Leçon de la
  [fiche #235](../journal/235-adaptateur-antigravity-cli.md) : avant un
  commit de gel, vérifier chaque livrable attendu dans les chemins gelés, pas
  seulement les tickets qu'on croit finis.
- **#270 fusionnée, puis relue** : neuf points, dont deux bloquants (une
  somme partielle de jetons publiée, une entrée publiée sans son cache). Il
  a fallu une seconde correction admise, la PR #272, puis une relecture
  ciblée de Karim le 08/12.
- **#271 (page publique) et #284 (guide) fusionnées, puis relues par
  Gemini** : quatre bloquants pour chacune (#286, #294).
- **#296 (lanceur) fusionnée avec quatre points de relecture connus**,
  reportés par Karim après les lancements (#297). C'était voulu : ils ne
  touchaient ni le lancement ni la reprise.

Aucune de ces fusions n'a touché un candidat : la première arrive avant tout
run, les autres sont dans `report/` ou `scripts/`. Mais le gel a dû admettre
deux corrections. Et le code de la page publique a gardé deux jours un N qui
ne comptait pas les arrêts comptés (#286, bloquant 4). Aucune campagne n'en
avait, et rien n'était encore publié : aucune page en ligne n'a été
fausse.

### Le lanceur de la phase D, jamais exécuté avant la phase D

`scripts/launch-phase-d.ts` (#293) a été écrit pour un seul usage : quinze
lancements, au même commit, sans fusion sur `main`.
- **Il a été testé avec un faux `gh`**, jamais contre la vraie API avant le
  11/12. La revue de Gemini a trouvé ce que les fonctions pures ne
  montraient pas : la coupure entre lancement et journal, une reprise
  cassée au rang 1, aucun délai sur les appels à `gh`. Le mode à blanc
  `plan` est né de cette revue. Source :
  [fiche #293](../journal/293-parametre-candidate-workflow-mesures.md).
- **La vraie API a montré ce que le faux ne disait pas** :
  - un job rendu sans `completed_at` minutes après sa fin (exécution
    48598397416) ;
  - un job repris par une relance partielle, avec un démarrage antérieur à
    sa création (-1 584 s).

  Ces deux cas viennent de la CI de la PR #296, pas d'un essai du lanceur.
- **`starts` a été corrigé après les lancements** (#297) : attente négative
  sur un job repris, journal vide accepté, message faux sans job de mesure.
  Il ne lit qu'après coup et n'a donc rien changé aux mesures. Mais il est
  passé en phase D avec ces défauts connus.
- **Leçon** : un script qui sert une fois, le jour de la mesure, se répète
  sur la vraie API avant ce jour. Les faux outils dans le `PATH` ne montrent
  que les réponses qu'on a pensé à écrire.

### Les bases OSV de dates différentes

- **L'héritage de l'étape 5.** La campagne de démonstration compare une base
  npm du 01/12 à une base Maven du 02/12. Le score ne l'admet que sur une
  campagne de démonstration (`differingAuditDatabaseDates`, #223).
- **Une règle à préciser avant la phase D.** La spec disait « le même
  jour », sans dire lequel : le jour du téléchargement ou celui de la base.
  La revue du déroulé de #239 (cas 2) l'a posé. Décision de Karim du 10/12 :
  - c'est le jour UTC de la date de base (le plus grand `modified`), celui
    que compare le score ;
  - les deux Releases se font l'une après l'autre, loin de minuit UTC, et on
    retélécharge les deux, jamais une seule ;
  - jamais `differingAuditDatabaseDates`.
- **Ce qui a été obtenu** : `osv-npm-2026-12-11` (base du 11/12 à 07:30 UTC)
  et `osv-maven-2026-12-11` (base du 11/12 à 00:45 UTC), PR #298. Le même
  jour UTC, mais la base Maven date de 45 minutes après minuit : la marge
  que la règle cherchait n'était pas là.
- **Des citations des anciennes bases sont restées** dans
  `THIRD_PARTY_NOTICES.md` et dans un commentaire de
  `tests/gates/audit-stack.test.ts`. Elles ont été alignées le lendemain, par
  #297.
- **La page publique dit les deux dates** (« Bases d'avis relevées le … pour
  l'original et le … »), puisque le candidat est audité sur npm et le
  legacy sur Maven.

### La file d'attente de GitHub Actions

- **La revue du déroulé l'avait prévue** (#239, cas 4). 15 exécutions de 6
  groupes, à 65 s d'intervalle, dépassent la limite de jobs simultanés.
  Le chiffre exact devait être vérifié dans la documentation avant de
  lancer.
- **Mesuré** : le job `measures / reference` a démarré 12 à 24 s après la
  création de l'exécution pour les rangs 1 à 7, puis 379 à 922 s pour les
  rangs 8 à 15. La limite relevée est de 40 jobs simultanés (offre Pro,
  https://docs.github.com/en/actions/reference/limits). Avec 6 groupes par
  exécution, le 8e lancement la dépasse. Source : `notes.launchQueue` du
  fichier de campagne.
- **Conséquence** : l'espacement des lancements n'est pas celui des
  démarrages. Deux lancements sont toujours à plus de 73 s, deux démarrages
  se suivent à 54 s. L'ordre des démarrages suit quand même l'ordre des
  lancements, et la dernière référence a démarré la dernière.
- **Pas de conclusion sur les mesures.** Le lien entre l'attente et les
  mesures n'est pas étudié ; la page publique donne les attentes en limite,
  recalculées depuis le journal (`report/launch-queue.ts`).

### Les outils ont changé en route

- **Google** : la spec du 03/12 prévoyait Antigravity CLI sur Gemini 4
  Hydrogen.
  - Son run de contrôle a été coupé à la 21e requête : 20 requêtes par jour
    sur l'offre gratuite (`20261205T155029Z`).
  - Gemini 3.5 Flash Lite (500 requêtes par jour) l'a remplacé, déclaré en
    modèle personnalisé, absent de la liste de l'outil (ADR 0013, 05/12).
  - La phrase de l'ADR, « le seul » modèle gratuit au quota suffisant, était
    fausse : correction datée du 07/12.
- **Codex** : `gpt-oss:20b` en local n'a pas tenu dans la machine de 24 Go.
  Le modèle prend 14,50 Go, la VM et Docker 9,88 Go. Deux refus de mémoire,
  puis Codex branché et non mesuré (ADR 0014, 06/12).
- **L'hypothèse s'en trouve réduite.** La campagne compare deux outils sur
  des modèles de gammes différentes (prix publics relevés, ADR 0013), et la
  page le dit avant tout chiffre.

### D'autres frottements

- **Les phrases publiées ont été fausses plus souvent que les chiffres.**
  Sur #301 :
  - « mieux que l'original » pour un run dont les 38 échanges sont des 404 ;
  - « le non vérifié compte comme moins bien » ;
  - « les conditions de Google se contredisent », venu de l'ADR 0012 ;
  - du vert sur la sécurité d'un run qui garde trois failles.

  Toutes ont été trouvées par les revues et la relecture demandée par
  Karim, pas par les tests. Source :
  [fiche #240, vraie campagne](../journal/240-page-publique-vraie-campagne.md).
- **Un même chiffre calculé à plusieurs endroits.** N de la page publique ne
  comptait pas les arrêts comptés, et seul l'écriture du guide l'a montré
  (#241, #286). `report/quota.ts` avait sa propre copie du motif des routes
  (#281).
- **Des tests figeaient l'état courant d'un fichier qui grandit.**
  - `runs: []` dans les configurations a fait rougir les deux premières PR
    de run (#275).
  - `report/report.json` supposé être la démonstration a cassé les tests du
    rapport en phase D (#239).
- **Un refus d'`agent-run` en phase C**, le 09/12 à 18 h 08 (carnet de
  Karim) : `HEAD` n'était
  pas sur `origin/main`, qui avait avancé par les fusions des runs. Hors
  budget, l'agent n'avait pas démarré (#238).
- **`/usage` du compte de campagne n'a été noté que deux fois** en phase C.
  La part du quota prise par un run n'est pas reconstituable (#238).
- **La fiche de #237 n'a pas sa session d'origine** : « Difficultés » et
  « Leçons » sont à compléter par l'humain.

## Le fonctionnement de l'étape

- **Sessions** : la copie principale, le worktree `migrabench-130`, le
  worktree de relecture `migrabench-review` et `migrabench-runs` pour les
  runs de la phase C ([fiche #279](../journal/279-jamais-supprimer-un-worktree.md)).
  Une règle de `CLAUDE.md` interdit depuis le 09/12 de supprimer un worktree.
- **Les revues de conception ont été validées vite** : de 2 min (#249) à
  45 min (#241) entre la publication des cas et la validation de Karim,
  d'après l'heure des commentaires. Karim a corrigé une partie des
  propositions, et ses corrections ont pesé :
  - la passerelle du banc est née de sa correction de la revue de #236 :
    une liste d'autorisations par outil, appliquée aux trois outils (#256) ;
  - l'expiration des exécutions d'étalonnage (#249) ;
  - le budget de relance (#250, C1).
- **agy (Gemini) a relu des PR, pas des conceptions** : aucune revue d'agy
  n'est publiée dans une issue avant le code. Deux de ses quatre PR relues
  l'ont été après leur fusion (voir plus haut).
- **Les engagements de la rétro de l'étape 5** :
  - revue d'agy collée dans l'issue : partiel (#286 a d'abord reçu un
    résumé) ;
  - revue de conception pour tout ticket qui calcule ou affiche un verdict :
    tenu, rapport compris (#240, #241) ;
  - vraie lecture non technique avant le jalon 6 bis : non tenu. Aucun
    lecteur n'était disponible, et la spec a été modifiée le 12/12 pour
    publier avant, avec la limite écrite sous le titre de chaque page ;
  - ne rien modifier pendant `npm test` : aucun échec
    `stack-not-from-this-copy` dans les fiches de l'étape. Mais #235 a pris
    une preuve par un `npm test` lancé avant le commit qu'il prouvait, refaite
    ensuite sur le commit ;
  - l'étape commence par l'étalonnage : #89 en phase A, puis l'étalonnage de
    la phase D versionné par une PR qui ne touche aucune de ses entrées
    (PR #299) ;
  - un run lancé comme la campagne : tenu, sans fusion pendant les
    lancements de la phase D.
- **Durée des sessions et temps humain** : non relevés.

## Ce qui a coûté

- **CI : 4 280 min de jobs en dix jours**, contre 2 102 min en un peu plus
  d'un jour à l'étape 5 :

  | Workflow | Durée cumulée |
  |---|---|
  | Mesures (tous groupes) | 2 744 min |
  | Tests du banc | 650 min |
  | Oracle | 492 min |
  | Étalonnage (cinq parties et assemblage, #89) | 276 min |
  | Autres workflows | 117 min |

  « Mesures » en porte 64 %. Ses 15 lancements manuels sur `main`, ceux de
  la phase D, en portent 1 515 min, soit 35 % du total. Les deux lancements
  manuels de la branche de #293 en portent 100. Les 914 exécutions sur des
  PR, dont les dix PR de run de la phase C, portent le reste.
- **Aucune campagne perdue.** À l'étape 5, une fusion pendant l'attente avait
  coûté 492 min. Ici, aucune mesure de la phase D n'est relancée ni
  abandonnée.
- **Échecs en CI** : 24 exécutions en échec, dont :
  - 14 du job « Fiche de formation » ;
  - 6 de « Tests du banc », dont les deux premières PR de run (#273 et
    #274, corrigé par #275) ;
  - 2 de « Mesures » : un lancement de diagnostic sur la branche de #293, et
    le groupe `xss` sur la PR #298 ;
  - 1 de « Provenance de la campagne », au premier commit de la PR #300
    (exécution 48872751841) ;
  - 1 de « Publication », attendu : la fusion de #305 précède l'activation
    de Pages.

  18 exécutions ont été annulées, dont 14 de « Fiche de formation ».
- **Un échec du job d'agrégat sans aucun échec de mesure** : sur la PR #296, il a
  échoué alors que ses six groupes étaient verts, parce que l'API rendait un
  job sans `completed_at` (exécution 48598397416). Seul ce job a été relancé
  ([fiche #293](../journal/293-parametre-candidate-workflow-mesures.md)).
- **Quota des outils** : non reconstituable pour Claude Code (deux relevés
  de `/usage` seulement, #238). Pour Antigravity, les journaux de la
  passerelle comptent des 429 dans les cinq runs (12, 8, 11, 6 et 11) et
  13 réponses 503 sur trois runs. Coût payé : zéro en plus des abonnements
  (ADR 0012).

## Règles adoptées pendant l'étape

- **La passerelle du banc est la source de vérité du modèle et de
  l'effort**, pour les trois outils. Le secret vit dans son conteneur, et la
  télémétrie est bloquée de la même façon pour tous. Origine : #236, #256.
- **Un seul budget de relance par configuration** pour les interruptions et
  les pannes du banc pendant l'agent. Au deuxième arrêt, le run compte comme
  non complet. Origine : #250, décision de Karim du 04/12.
- **La VM de Docker est figée dans le kit, à l'octet**, avec la version de
  Docker Desktop. Origine : #250.
- **Le gel des critères** : `gates/`, `oracle/` et `score/` ne changent
  plus après le commit de gel, sauf correction admise listée dans le fichier
  de campagne. Une fusion se lit par `--first-parent -m`. Origine : #233,
  #237.
- **Le fichier de campagne liste toutes les tentatives d'étalonnage depuis
  le gel**, sans trou de numéro, et une règle désigne la retenue. Origine :
  #249.
- **Une configuration fige sa déclaration, pas ses listes de runs.**
  Origine : #275.
- **Un chiffre ou une phrase de la page lit le score, il ne le redéduit
  pas.** « Non vérifié » suit `notEvaluable`, partout. Pas de vert avec une
  faille constatée, non exclue ou non vérifiée. Pas de couleur sans seuil.
  Origine : #240, relecture de #301 (spec du 12/12).
- **Le guide : un niveau et une source par recommandation**, aucun nombre
  tapé, aucun choix d'outil, le cadrage seulement en « piste ». Le contrôle
  du texte est un garde-fou lexical, et la relecture reste la dernière
  barrière. Origine : #241, amendements des 09/12 et 10/12.
- **Publier avant la lecture non technique, à condition de le dire** sous
  le titre de chaque page. Origine : modification de la spec du 12/12
  (#242).
- **Les conditions des fournisseurs se citent mot pour mot, avec lien et
  date de lecture**, et la version lue quand elle dépend du pays. Origine :
  ADR 0015, #243.
- **Ne jamais supprimer un worktree.** Origine : #279.

## Ce qu'on change pour l'étape 7

- **La revue externe se fait avant la fusion, et sa relecture ciblée ne
  porte que sur les bloquants.** Un point nouveau trouvé à la relecture va en
  limite de la PR, ou dans une issue s'il change un verdict. Sinon chaque
  tour en appelle un autre. Origine : #287 et #295, trois tours chacune.
- **Une revue se colle entière dans l'issue**, comme le demandait déjà
  l'étape 5. Un résumé oblige à reconstituer la revue (#286).
- **Corriger la classe, pas l'exemple.** Avant de pousser la correction d'un
  contournement signalé, chercher les variantes au même niveau du format,
  puis aux autres niveaux. Origine : #256, #294, #301.
- **Avant un commit de gel, une liste des livrables attendus dans les
  chemins gelés**, cochée fichier par fichier dans la PR du gel. L'étape 7
  gèle de nouveau un kit (les skills et la pile fournie à l'agent). Origine :
  #235, #237.
- **Un script qui ne sert qu'une fois se répète sur la vraie API avant le
  jour J.** Pour l'étape 7 : répétition du lanceur par `plan`, puis un
  lancement de diagnostic sur une branche. Le coût en minutes de CI est
  écrit dans le ticket. Origine : #293, #297.
- **L'ordre des mesures tient compte de la limite de jobs simultanés.**
  Avant d'écrire l'ordre, compter groupes × lancements contre la limite
  relevée. Puis espacer les lancements pour que les démarrages le soient
  (attendre le démarrage du précédent), ou écrire l'attente comme une
  condition connue. Origine : #239.
- **Les bases d'avis se refigent dans la même heure**, pas seulement le même
  jour, et la PR qui les refige cherche toutes les citations des anciennes
  (`grep -rn osv-npm-`). Origine : #239, #297.
- **`/usage` noté avant et après chaque run de l'étape 7, dès le premier.**
  La consommation de la phase C n'est pas reconstituable. Origine : #238.
- **Remettre l'arbre sur `origin/main` juste avant chaque `agent-run`.**
  Origine : #238.
- **La fiche s'écrit dans la session du ticket.** Celle de #237 ne le
  pouvait plus.

## Reste ouvert

### Issues ouvertes

- **#242 · Lecture non technique** (`ready-for-agent`). Questions, réponses
  attendues et mode d'emploi sont versionnés (PR #306), la lecture n'a pas
  eu lieu. La page publique et le guide le disent sous leur titre.
- **#232 · Spec de l'étape 6** (`ready-for-agent`). C'est le parent ; tous
  ses enfants sont fermés sauf #242. Proposition : le fermer avec #242, la
  spec restant versionnée dans `docs/specs/06-campagne-as-is.md`.

### Campagne et mesure

- Le score ne contrôle ni l'ordre des lancements ni le champ `notes` du
  fichier de campagne : un test et le rapport le font. —
  [#239](../journal/239-phase-d-mesure-campagne.md)
- Le lien entre la file d'attente et les mesures n'est pas étudié. —
  [#239](../journal/239-phase-d-mesure-campagne.md)
- Les jetons d'Antigravity : l'absence conjointe de
  `cachedContentTokenCount` et de `cacheTokensDetails` est indiscernable
  d'un cache à zéro. — spec 06, [#235](../journal/235-adaptateur-antigravity-cli.md)
- La durée d'Antigravity mesure surtout le quota par minute de l'API
  (289,4 s d'attente sur 379,3 s au run de contrôle). — spec 06 (G8)
- On prouve que l'effort est demandé, pas qu'il est appliqué. — spec 06,
  [#256](../journal/256-passerelle-claude-code-antigravity.md)
- Un test de #235 a échoué une fois sur 2 568, non reproduit et non
  identifié. — [#235](../journal/235-adaptateur-antigravity-cli.md)

### Page publique et guide

- Aucun lecteur non technique n'a lu la page ni le guide. — #242
- Le contrôle du texte du guide est lexical : un synonyme l'a franchi
  (« façons de guider l'agent »), et ses limites acceptées sont dans la
  spec 06. — [#241](../journal/241-contenu-mesure-guide.md),
  [#294](../journal/294-guide-revue-externe-284.md)
- Les fiches de l'étape 6 ne sont pas encore rangées dans
  `docs/formation/README.md`.
