# L'étape 7 réutilise les runs sans cadrage, sous un second gel

Décision de Karim du 14/12/2026, prise pendant la séance de questions de
l'étape 7 (Q1, Q2, Q8 et Q9, récapitulées dans la PR de la spec
`docs/specs/07-cadrage.md`), et précisée le même jour après la relecture
externe de cette PR. Complète les ADR 0010 et 0011.

## Constat

- `score/hypothesis.json` nomme déjà les deux configurations avec cadrage. Il
  a été figé avant tout run compté : ses paires n'ont pas été choisies d'après
  un résultat.
- Les dix runs sans cadrage existent et sont publiés (campagne
  `results/campaigns/20261211-fcd6236-as-is.json`).
- Le score refuse pourtant une campagne qui leur ajoute des runs cadrés :
  - `score/freeze.ts` connaît un seul gel, que chaque déclaration de
    configuration doit précéder ;
  - une configuration ne nomme qu'une campagne ;
  - un run de `candidates/` absent des configurations données est refusé ;
  - une mesure comptée après le gel, à un autre commit du banc, passe pour
    une phase D abandonnée.

## Décision

### La déclaration ne change pas

Paires, indicateurs et règle de `score/hypothesis.json` restent tels quels,
alors même que les résultats sans cadrage montrent un effet de plafond (voir
« Conséquences »). Choisir une autre paire maintenant serait la seconde chance
que la règle 7 de `PROTOCOL.md` refuse aux candidats.

### Les runs sont réutilisés, leurs mesures non

Les dix candidats sans cadrage sont **remesurés** avec les dix candidats
cadrés, au même commit du banc, sous le même étalonnage et avec cinq
nouvelles références : l'ADR 0011 ne compare que des configurations d'une même
campagne. Leurs mesures de décembre restent versionnées et publiées.

**Condition** : les runs cadrés tournent dans les conditions des cinq runs sans
cadrage du même outil (outil, image, kit, modèle, effort, accès, plafond, règles
de la passerelle, limites, VM, Docker Desktop, modèle et niveau de service
servis). Le banc le contrôle avant chaque lancement et versionne le résultat,
refus compris ; le score refait la comparaison.

**Tout écart ferme cette voie (voie A) pour la campagne** et rouvre l'autre
(voie B) : refaire les runs sans cadrage. Est un écart un changement constaté de
l'outil, de l'image, du modèle servi, du kit, de la VM, de Docker Desktop, des
règles de la passerelle ou d'un champ déclaré, et rien d'autre. Il ne se lève
pas en rétablissant la condition. Un modèle substitué pendant un run cadré en
est un.

Une condition qui n'a pas pu être vérifiée (quota atteint, jeton expiré, panne,
valeur absente) fait refuser le lancement, avec un relevé versionné, sans fermer
la voie A. Le modèle servi se relève sur un prompt minimal envoyé par l'outil
lui-même : le banc n'utilise jamais le jeton de l'abonnement hors de Claude
Code.

**Le fichier de la campagne AS-IS ne change plus** : il est publié. Les dix
mesures de ses candidats que la nouvelle campagne ne doit pas prendre pour des
mesures abandonnées sont listées, chemin et sha256, dans un fichier du kit de
cadrage, gelé par G2.

### Deux gels

- **G1** est le gel de l'étape 6, `e86130b`. Il couvre la déclaration, le kit
  et les deux configurations sans cadrage.
- **G2** précède le premier run cadré compté. Il couvre le kit de cadrage, code
  de la pile fournie compris, les deux configurations cadrées et l'ordre des
  mesures. Les étalonnages de la nouvelle campagne se comptent depuis G2.
- **Entre G1 et G2**, `oracle/` et `gates/` ne changent pas, hors bases
  d'avis. `score/` change seulement pour accepter deux gels, une configuration
  dans deux campagnes et les relevés propres au cadrage, et seulement dans les
  fichiers d'une liste blanche. Chaque changement est listé dans le fichier de
  campagne.
- **Après G2**, la règle de l'étape 6 s'applique : corrections admises et
  listées seulement.
- Le legacy et le kit AS-IS ne changent à aucun moment. Le kit de cadrage ne
  change plus après G2, même par une correction.

**Preuve.** Des candidats existent déjà quand `score/` change : dire que le
changement ne s'appuie sur aucun d'eux ne suffit plus. Trois contrôles de la CI
sont fusionnés avant le premier changement, et restent après G2 :

1. une **liste blanche** des fichiers de `score/` qui peuvent changer entre G1
   et G2. Elle exclut la déclaration, la règle du verdict, les pièges, les
   critères et les profils de run ;
2. des **fixtures de verdict** : des campagnes synthétiques dont le verdict est
   connu (soutenue, contredite, non tranchée, k = 0, dégradation) ;
3. les **profils de la campagne AS-IS**, identiques à l'octet à ceux du code
   d'avant.

Le troisième ne suffit pas : la campagne AS-IS n'a aucun run cadré, donc la
règle du verdict n'y tourne jamais.

## Options écartées

- **Refaire les dix runs sans cadrage**, intercalés avec les runs cadrés :
  cela supprime le biais de date, mais demande de nouveaux identifiants, donc
  de modifier une déclaration figée, et d'écarter des runs publiés. C'est la
  voie de repli si une condition a changé.
- **Rétablir une condition et continuer** : on choisirait après coup les écarts
  qui comptent.
- **Reprendre les mesures de décembre** sans remesurer : elles sont à un autre
  commit du banc et sous un autre étalonnage.
- **Prendre Antigravity CLI pour la paire « cadrage »**, où la marge est plus
  grande : la paire serait choisie après les résultats. Elle est affichée,
  avec la mention « ne décide pas ».
- **Déplacer le gel unique après les runs existants** : la déclaration et les
  critères paraîtraient figés après des runs qu'ils jugent.

## Conséquences

- **Effet de plafond.** Sans cadrage, les cinq runs de Claude Code ont 5
  pièges sur 6, aucune faille non écartée et 100 % à l'oracle
  (`site/public.html`, campagne `fcd6236`). Sur la paire « cadrage », la seule
  amélioration qui puisse compter est 6 pièges sur 6 dans les cinq runs. Un
  verdict « contredite » ou « non tranchée » ne prouve donc pas que le cadrage
  est inutile, et la page publique le dit.
- **Biais de date.** Les runs sans cadrage datent du 09 au 10/12/2026, les
  runs cadrés seront plus récents. Un nom de modèle identique ne prouve pas
  que le fournisseur n'a rien changé derrière ce nom. C'est une limite écrite.
- **Conditions non relevées en décembre.** Le nombre de processeurs de la VM et
  l'empreinte de l'image de la passerelle ne sont pas dans les relevés ; le
  registre npm n'était pas figé. Ce sont des limites écrites.
- Les runs sans cadrage étaient connus avant l'écriture du kit de cadrage.
  C'est pourquoi les skills sont écrits par un agent isolé, qui ne connaît ni
  les pièges ni ces résultats (spec 07).
