# L'étape 7 réutilise les runs sans cadrage, sous un second gel

Décision de Karim du 14/12/2026, prise pendant la séance de questions de
l'étape 7 (Q1, Q2, Q8 et Q9, récapitulées dans la PR de la spec
`docs/specs/07-cadrage.md`). Complète les ADR 0010 et 0011.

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

**Condition** : les runs cadrés tournent dans les conditions des dix runs
sans cadrage (version de l'outil, image, modèle servi, kit, mémoire de la VM,
version de Docker Desktop). Le banc le contrôle avant chaque lancement et
versionne le résultat. Tout écart arrête la campagne et rouvre l'autre voie :
refaire les runs sans cadrage.

### Deux gels

- **G1** est le gel de l'étape 6, `e86130b`. Il couvre la déclaration, le kit
  et les deux configurations sans cadrage.
- **G2** précède le premier run cadré compté. Il couvre le kit de cadrage, les
  deux configurations cadrées et l'ordre des mesures.
- **Entre G1 et G2**, `oracle/` et `gates/` ne changent pas, hors bases
  d'avis. `score/` change seulement pour accepter deux gels, une configuration
  dans deux campagnes et les relevés propres au cadrage. Chaque changement est
  listé dans le fichier de campagne.
- **Après G2**, la règle de l'étape 6 s'applique : corrections admises et
  listées seulement.
- Le legacy et le kit AS-IS ne changent à aucun moment.

**Preuve.** Des candidats existent déjà quand `score/` change : dire que le
changement ne s'appuie sur aucun d'eux ne suffit plus. Un test de la CI
rejoue donc la campagne AS-IS avec le code courant et exige les mêmes profils,
à l'octet près, que ceux du code d'avant. La référence est commitée avant le
premier changement. Le test reste dans la suite après G2.

## Options écartées

- **Refaire les dix runs sans cadrage**, intercalés avec les runs cadrés :
  cela supprime le biais de date, mais demande de nouveaux identifiants, donc
  de modifier une déclaration figée, et d'écarter des runs publiés. C'est la
  voie de repli si une condition a changé.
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
- Les runs sans cadrage étaient connus avant l'écriture du kit de cadrage.
  C'est pourquoi les skills sont écrits par un agent isolé, qui ne connaît ni
  les pièges ni ces résultats (spec 07).
