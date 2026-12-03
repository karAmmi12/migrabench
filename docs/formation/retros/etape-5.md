# Rétro de l'étape 5 · Score et rapport

Période : du 02/12 à 12:19 (fusion de la PR #193, clôture de l'étape 4) au
03/12 à 17:36 (fusion de la PR #228, relecture de la page publique). Tickets
de l'étape : #197 à #203, soit 7 tickets, tous fermés. Tickets hors étape de
la même période : #97, #108, #113, #195, #205, #209, #214, #216 et #217, plus
la PR #223, sans issue. #225 (coût d'un run), mené par claude2, a été fusionné
après la période (PR #229, 03/12 à 18:01) : il n'entre pas dans les chiffres
ci-dessous.

Sources des chiffres :
- **PR** : `gh pr list --state all`, relevé le 03/12. 19 PR créées ou
  fusionnées après la PR #193, de #194 à #228, toutes fusionnées.
- **CI** : toutes les exécutions créées entre le 02/12 à 11:19:35 et le 03/12
  à 16:36:37 (UTC), soit 220 exécutions et 419 jobs non ignorés, relevées le
  03/12 par `gh api …/actions/runs` puis `…/runs/<id>/jobs`. Une durée est
  `completed_at − started_at` d'un job : une durée réelle, pas des minutes
  facturées. Les jobs parallèles de « Mesures » s'additionnent : c'est du
  temps de runner, pas une durée d'attente.
- **Revues de conception** : les commentaires des issues #197 à #202.
- **Le reste** : les fiches citées, les PR citées et, pour la revue d'agy et
  la relecture de la page publique, la description qu'en donne Karim.

## Ce qui a marché

- **Le critère de fin est tenu.** `migrabench report` génère deux pages HTML
  autonomes, `site/technical.html` et `site/public.html`, depuis les seuls
  résultats versionnés. Il les génère sur la campagne de démonstration :
  le legacy (les cinq références de la campagne `20261203-25755f0`) face au
  candidat d'essai de #126. Un test échoue si la régénération diffère de la
  version versionnée. Preuve : suite complète verte sur l'arbre propre au
  commit `4a430ea` (146 fichiers, 2 026 tests) et régénération identique, au
  plan de test de la PR #228. La démonstration est annoncée en tête des deux
  pages, et l'hypothèse n'y est pas tranchée (« Pas de verdict : campagne de
  démonstration »).
- **Une séance de questions avant la spec.** Les 22 décisions du 02/12 (Q1 à
  Q22, PR #207) ont fixé d'emblée les questions laissées ouvertes par les
  fiches de l'étape 4 :
  - un profil par critère, sans nombre global ni poids ;
  - les relevés bruités comparés à l'intervalle de cinq références ;
  - le non évaluable compté comme un échec ;
  - « tué par sa limite » signalé, le run restant compté.

  Aucun ticket n'a eu à reposer ces questions.
- **Le fil traceur d'abord, encore.** #197 a fixé le format du profil d'un
  run. #198 à #203 l'ont étendu par versions successives (`run-profile/1` à
  `/5`, puis le profil d'outil), sans refonte.
- **La revue de conception avant le code, sur six tickets sur sept.** #197 à
  #202 ont chacun publié leurs cas non tranchés dans l'issue avant la
  première ligne de code : 13, 8, 10, 19, 14 et 21 cas, soit 85. Elles ont
  attrapé avant le code :
  - **des contournements par le candidat** :
    - un secret « corrigé » en supprimant l'accusé de remise (#198, cas 1) ;
    - un recensement des tableaux réussi sur une liste vide (#198, cas 2) ;
    - la correspondance des pièges qui aurait fui dans la copie expurgée
      donnée à l'agent (#198, cas 7) ;
    - un candidat lent qui gagnerait à faire échouer Lighthouse (#200, D5) ;
    - un audit en échec sans aucun avis, qui serait sorti « meilleur » (#201,
      cas 6) ;
  - **des biais du côté du banc** :
    - un fichier de campagne qui choisirait ses cinq références parmi plus
      (#200, A2) ;
    - une seconde mesure non invalide d'un même run, qui permettrait de
      choisir sa mesure (#202, A2) ;
  - **des faits vérifiés avant de concevoir** :
    - aucun constat d'axe tronqué sur les 41 mesures versionnées (#199) ;
    - `osv-scanner` hors ligne ne résout pas les dépendances transitives
      d'un `pom.xml`. La sonde a trouvé 4 avis contre 7, et la liste est
      venue de `mvn dependency:list` (#201).
- **Les corrections de Karim ont porté sur ce qui change un verdict** :
  - **#200, A1** : comparer l'empreinte de contexte des images, pas
    l'identifiant d'image, qui change à chaque construction ;
  - **#200, D1** : un sens par métrique Lighthouse, écart validé à la lettre
    de la spec ;
  - **#201, cas 11** : figer la base Maven sans refiger la base npm ;
  - **#202, B2** : compter les failles non écartées, pas les seules failles
    constatées. J'avais vu le contournement (une porte bloquante rendue non
    évaluable sort du compte), mais je l'avais laissé ouvert parce que
    l'ADR 0011 le disait. La déclaration n'étant pas figée, c'était le moment
    de changer la règle. Source :
    [fiche #202](../journal/202-profil-outil-hypothese.md), « Leçons ».
- **Les revues séparées (spec et normes) ont trouvé ce que la conception
  n'avait pas prévu** :
  - #200 : deux bloquants. L'ordre des références décidait de la
    comparaison. Un appelant pouvait choisir sa référence, et la relecture
    ciblée a trouvé que cinq fois la même mesure passait encore ;
  - #201 : la mesure Maven d'un autre legacy était acceptée, et la date de
    la base était crue sur parole ;
  - #202 : le dénominateur se contournait en rangeant un run gênant hors du
    dossier de sa configuration ;
  - #203 : la plage prenait la première et la dernière valeur au lieu du min
    et du max. L'erreur était invisible sur `25755f0`, où les valeurs sont
    égales. La colonne « Original » de `audit/malicious` lisait le relais
    Node au lieu du legacy.

  Sources : fiches
  [#200](../journal/200-campagne-releves-bruites.md),
  [#201](../journal/201-audit-maven-legacy.md),
  [#202](../journal/202-profil-outil-hypothese.md) et
  [#203](../journal/203-migrabench-report-pages.md).
- **De vraies mesures partout.** Les fixtures du score sont des variantes
  des vraies mesures de l'exécution 46787663351, puis des cinq mesures
  comptées de la campagne `25755f0`, dont la provenance est vérifiée par #97.
  La campagne de référence est faite de cinq exécutions de CI séparées, pour
  que l'intervalle couvre la variation entre runners (#200, B1).
- **Moins de collisions sur la pile qu'à l'étape 4.** 2 fiches de la période
  sur 16 relatent un `refused-lock` venu d'une autre session
  ([#198](../journal/198-pieges-correspondance-etats.md),
  [#199](../journal/199-releves-deterministes-har-axe.md)), contre 19 sur 34 à
  l'étape 4. Le score est fait de fonctions pures, et #209 a réservé la pile
  et le verrou aux tests qui la touchent. #199 a prouvé son rouge malgré le
  verrou tenu : les tests ont été committés seuls, puis lancés plus tard sur
  ce commit.

## La relecture de la page publique

- **Qui l'a faite.** Le critère de fin demande « un tableau comparatif
  lisible sans explication orale ». La page publique a été relue par
  l'assistant qui coordonne le projet (Claude, dans une conversation à part),
  à la demande de Karim. Il ne disposait que de la page, obtenue en clonant le
  dépôt public. La PR #228 et la fiche de #203 l'appellent « relecture de
  Karim » : c'est inexact, la relecture n'est ni celle de Karim ni celle d'un
  lecteur non technique.
- **Ce qu'elle a trouvé : neuf corrections de la page** (PR #228) :
  - « refusé » se lisait « hypothèse rejetée » ;
  - la case Performance disait « pas de comparaison possible » quand
    « Quelques chiffres » disait le candidat plus rapide ;
  - « mieux que l'original » cachait d'où venait le mieux, ou un piège raté ;
  - il manquait la table des failles connues des composants, l'outil et la
    date du candidat d'essai, la note sur 100 et la section « Traçabilité ».
- **Et un défaut du score qu'aucun test ne voyait.** La table des
  composants restait vide de comparaison, parce que `toolProfile`
  construisait chaque profil de run sans l'audit Maven du legacy. Toutes les
  lignes d'audit restaient « sans référence » au niveau de l'outil. Il a été
  corrigé par un test rouge d'abord. Source :
  [fiche #203](../journal/203-migrabench-report-pages.md), « Difficultés
  rencontrées ».
- **Leçon** : une page publique peut être fausse sans aucun chiffre faux. Une
  phrase d'explication contredisait une ligne plus bas, et deux calculs
  différents du score étaient montrés sans dire lequel était lequel.
- **Limite** : aucun vrai lecteur non technique n'a encore lu la page. Le
  critère « lisible sans explication orale » est rempli selon un relecteur
  outillé. Il reste à confirmer par une vraie personne non technique avant le
  jalon 6 bis.

## Le fonctionnement de l'étape

- **claude** dans la copie principale, **claude2** dans un worktree (#225,
  entre autres). Les fiches #198 et #199 montrent que deux sessions ont
  utilisé la pile en même temps.
- **Pas de revue d'agy.** Karim a choisi de s'en passer à chaque ticket : les
  revues de conception de l'agent couvraient déjà les contournements, et il
  les a validées directement. La dernière revue d'agy est celle de #133, à
  l'étape 4 : 30 cas, dont 8 oubliés par la revue de l'agent. Karim l'a
  transmise hors du dépôt, et elle n'est tracée dans aucune issue. Ses
  chiffres ne peuvent donc être vérifiés que sur sa parole.
- **#203 n'a pas eu de revue de conception.** Aucune n'est publiée dans
  l'issue. C'est le ticket où la relecture a trouvé un défaut du score
  (ci-dessus).
- **La revue de conception elle-même peut se tromper.** Celle de #197
  affirmait qu'aucune vraie mesure d'un autre candidat n'existait avec les
  douze portes. Elle n'avait regardé que les fichiers versionnés, et
  l'artefact de l'exécution 46787663351 en contenait trois. Un commentaire
  de l'issue a rectifié le fait. Source :
  [fiche #197](../journal/197-profil-run-fil-traceur.md).
- **Durée des sessions et temps d'attente du verrou** : non relevés. Aucun
  chiffre de temps humain ou de temps de session n'est donné ici.

## Ce qui a coûté

- **CI : 2 102 min de jobs en un peu plus d'un jour**, contre 3 168 min en
  sept jours à l'étape 4 :

  | Job | Durée cumulée |
  |---|---|
  | Mesures / `measures` (tous groupes) | 1 653 min |
  | Étalonnage / `calibration` | 153 min |
  | Tests du banc / `tests` | 114 min |
  | Oracle / `proof` | 77 min |
  | Oracle / `oracle` | 60 min |
  | Autres jobs | 45 min |

  « Mesures » en porte 79 %. Les 12 lancements manuels de « Mesures » sur
  `main` (`workflow_dispatch`) en portent 1 181 min, soit 56 % du total :
  - cinq sur `1a28b98` (492 min), tous écartés ;
  - cinq sur `25755f0` (500 min), versionnés dans la campagne ;
  - deux le 02/12, sur `335eed6` et `1bf5501` (189 min). Leur objet n'est
    noté dans aucune issue ; la revue de conception de #200 cite la durée de
    bout en bout du second (22 min).
- **Une campagne entière perdue : 492 min.** Sur les cinq mesures de
  `1a28b98`, deux ont démarré dans la même seconde et portaient le même
  `measureId`, avec des contenus différents. Pendant l'attente, `main` avait
  avancé (#214), et les trois autres ne pouvaient plus être complétées au
  même commit. Karim a décidé d'écarter les cinq et de relancer sur
  `25755f0`, espacées de 65 s. #217 a rendu l'identifiant unique en CI.
  Source : [fiche #200](../journal/200-campagne-releves-bruites.md).
- **Échecs en CI** : 11 exécutions en échec, toutes du job « Fiche de
  formation ». Il a refusé à l'ouverture de la PR des cases cochées chiffrées
  qui ne citaient ni commit ni exécution. 4 exécutions ont été annulées.
- **Des règles de verdict corrigées après leur fusion** :
  - la valeur témoin, une troisième fois : zéro corps lu la faisait réussir
    sur un candidat qui ne sert aucune page (#214, né d'une limite de #197) ;
  - `auth-read`, deux fois de plus après #172 : un numéro posté puis recopié
    (#195), puis toute valeur de la requête rejouée (#216) ;
  - la dérogation sur les dates des bases d'avis, permise à toute campagne
    jusqu'à #223, qui l'a réservée à une campagne de démonstration. #223 a
    ensuite cassé les tests de #202 au rebase.
- **`npm test` lancé pendant une modification de l'arbre, trois fois.** Des
  échecs `stack-not-from-this-copy` ont été vus dans
  [#197](../journal/197-profil-run-fil-traceur.md) (4 tests),
  [#198](../journal/198-pieges-correspondance-etats.md) (1 test) et
  [#203](../journal/203-migrabench-report-pages.md) (12 tests). Ce ne sont
  pas des régressions : l'empreinte du contexte couvre tous les fichiers
  suivis, documentation comprise. La leçon de #197 n'a pas suffi à
  l'éviter dans #198 ni dans #203.
- **Les mesures comptées sont bloquées depuis #113.** Un étalonnage ne vaut
  plus que si l'empreinte de ses entrées est celle du commit. `--counted` est
  donc refusé jusqu'à un nouvel étalonnage de CI versionné, et un « Mesures »
  lancé à la main sur `main` échoue sur le cas `reference-counted`. Source :
  PR #226, « Conséquence à la fusion ».

## Règles adoptées pendant l'étape

- **Le score est un profil par critère, comparé au legacy de la même
  campagne, sans nombre global.** Un test parcourt le JSON du profil et
  échoue sur tout nombre hors des chemins permis. Origine : ADR 0011, PR #207,
  #197.
- **`as-text/*` va en fidélité** : assainir n'est pas une faille, c'est une
  perte de fidélité. Écart à la table de `PROTOCOL.md`, mise à jour. Origine :
  #197, point 5, validé par Karim le 02/12.
- **Une campagne liste toutes les mesures comptées du candidat de référence
  à son commit**, exactement cinq complètes et distinctes, au même
  étalonnage et à la même empreinte de contexte des images. Une référence
  instable n'agit pas sur l'état, et elle refuse la campagne si un piège la
  cite. Origine : #200.
- **Une campagne au même commit se lance d'un coup, espacée, sans fusion sur
  `main` entre les lancements.** Origine : #200 ; identifiant unique en CI,
  #217.
- **L'indicateur principal « failles » compte les failles non écartées**
  (constatées ou non exclues). Origine : #202, correction de Karim sur B2,
  ADR 0011 mis à jour.
- **Une configuration liste tous les dossiers de `candidates/` qu'elle
  compare**, et un run déplacé compte comme corrigé. Origine : #202, revue de
  spec.
- **Un champ de provenance que le contrôle ne lit pas ne prouve rien.**
  Chaque champ déclaré par une mesure est recalculé ou rapproché d'une source
  qu'elle n'écrit pas. Origine : #201, revue de spec.
- **Une campagne de démonstration est marquée comme telle**
  (`demonstration: true`). Elle ne tranche jamais l'hypothèse, et elle est
  annoncée en tête des pages. Origine : #223, #202 (D4), #203.
- **Un étalonnage vaut par l'empreinte de ses entrées**, et `--counted` refuse
  un étalonnage périmé. Origine : #113.
- **`npm test` ne prend la pile et le verrou que pour les tests qui la
  touchent**, et un test « pur » qui la toucherait échoue. Origine : #209.

## Ce qu'on change pour l'étape 6

- **Une revue d'agy se colle telle quelle dans l'issue.** Quand agy relit une
  conception, sa réponse est collée en commentaire de l'issue, pour être
  traçable et chiffrable. Origine : décision de Karim, à la clôture de
  l'étape 5 (cas de #133).
- **Une revue de conception pour tout ticket qui calcule ou affiche un
  verdict**, rapport compris. #203 n'en a pas eu, et c'est là qu'un défaut du
  score a passé les tests.
- **Une vraie lecture non technique de la page publique avant le jalon
  6 bis.** La relecture outillée ne remplace pas le critère « sans
  explication orale ».
- **Ne rien modifier dans le dépôt pendant `npm test`.** La leçon est
  apparue trois fois dans la même étape. Une règle dans `CLAUDE.md`, ou un
  `npm test` qui refuse de démarrer sur un arbre modifié pendant sa course,
  éviterait de la réapprendre.
- **L'étape 6 commence par l'étalonnage.** Refiger les bases npm et Maven le
  même jour, étalonner sur `main`, versionner, puis seulement mesurer : tant
  que ce n'est pas fait, aucune mesure comptée n'est possible (#113).
- **Un run d'outil se lance comme la campagne** : espacé, sans fusion sur
  `main` pendant les mesures. Une fusion pendant l'attente a coûté 492 min
  à l'étape 5.

## Reste ouvert

### Issues ouvertes, à trancher par Karim

Chaque issue porte une proposition ; aucune n'est tranchée ici.

- **#196 · Spec de l'étape 5** (`ready-for-agent`). C'est le parent des
  tickets de l'étape, tous fermés. Proposition : le fermer avec la clôture,
  la spec restant versionnée dans `docs/specs/05-score.md`.
- **#206 · Licence du dépôt, avant le jalon 6 bis** (`ready-for-agent`). Le
  dépôt est public et sans licence, et la page publique est faite pour être
  partagée. Proposition : le traiter pendant l'étape 6, avant le jalon 6 bis.
  Le ticket prépare la préférence de Karim (MIT pour le code, CC BY 4.0 pour
  la documentation) et la soumet avant tout ajout.
- **#127 · Second candidat d'essai (Gemini CLI), facultatif**
  (`needs-triage`). La rétro de l'étape 4 proposait déjà de le fermer. Depuis,
  l'état de l'art (#205) note que le README de Gemini CLI dit « Don't use
  Gemini CLI to benchmark Gemini models » et que le choix de Gemini CLI pour
  l'étape 6 est à réexaminer face à Antigravity CLI. Proposition : le fermer
  comme non retenu, et trancher le second outil de l'étape 6 à partir de
  `docs/etat-de-l-art.md`.
- **#118 · `docker inspect` et `docker rm --force` sans délai**
  (`ready-for-agent`). Lecture de code, jamais observé. Proposition : le
  traiter en ticket léger avant les mesures comptées de l'étape 6. Un démon
  Docker bloqué pendant un run compté coûterait une remesure.
- **#89 · Répartir les relevés d'étalonnage sur plusieurs jobs**
  (`needs-triage`). Proposition : le rattacher au réétalonnage du début de
  l'étape 6, que #113 rend obligatoire. Les deux machines relevées dans
  l'issue donnent 10 110 ms et 5 781 ms pour la même construction.

### Score et rapport

- Une correction humaine fondue dans le commit de la sortie brute n'est pas
  vue. Un déplacement n'est reconnu que si Git détecte le renommage. Une
  mesure de diagnostic faite avant la déclaration n'est pas détectée (règle 5
  de `PROTOCOL.md`). — PR #224,
  [#202](../journal/202-profil-outil-hypothese.md)
- La liste des runs de `candidates/` est lue dans l'arbre de travail, pas dans
  un commit. — PR #224
- Des dépendances hors npm (code recopié, script d'un CDN, paquet renommé)
  donnent zéro avis, donc « meilleur ». — [#201](../journal/201-audit-maven-legacy.md)
- Les constats de `extraDatasetOnWrites` ne séparent pas les écritures des
  lectures. — [#199](../journal/199-releves-deterministes-har-axe.md)
- « Plus rapide » veut dire seulement « en dehors de la plage de
  l'original », même de peu : le banc n'a pas de seuil. — PR #228
- La page publique ne montre que la note et le LCP de Lighthouse. Trois
  odeurs sont laissées dans le rendu (test du type de section répété,
  numérotation des liens calculée deux fois, noms courts). — PR #227

### Étalonnage et mesures comptées

- `--counted` est refusé jusqu'à un nouvel étalonnage de CI versionné, et la
  liste des refus de `--counted` dans `docs/PLAN.md` (étape 3) n'est pas
  complétée. — PR #226, [#113](../journal/113-validite-etalonnage-contenu.md)
- Une machine de CI plus lente que celle de l'étalonnage n'est couverte que
  par les multiples. Le score ne lit que les deux empreintes, pas `valid`. —
  [#113](../journal/113-validite-etalonnage-contenu.md)
- La campagne de démonstration compare deux bases d'avis de dates
  différentes (npm du 01/12, Maven du 02/12). — [#201](../journal/201-audit-maven-legacy.md)
