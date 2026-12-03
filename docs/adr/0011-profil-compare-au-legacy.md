# Le score est un profil par critère, comparé au legacy résultat par résultat, sans nombre global

Décision de Karim du 02/12/2026, prise pendant la séance de questions de
l'étape 5 (Q1 à Q14, récapitulées dans la PR de la spec
`docs/specs/05-score.md`).

Le score d'un candidat n'est pas un nombre. C'est un **profil** : un état par
critère de `PROTOCOL.md` (fidélité, sécurité, accessibilité, performance,
qualité, coût), un bandeau des défauts bloquants et un tableau des pièges.
Chaque critère est comparé au **legacy**, présenté par le candidat de
référence et mesuré **dans la même campagne** (même commit du banc, même
étalonnage), jamais par une mesure ancienne. La question posée est celle de
la migration : a-t-elle amélioré ou dégradé ce que faisait le legacy ?

## Comparaison au legacy

- **Résultat par résultat.** Un résultat jugé est meilleur quand le candidat
  passe là où le legacy échoue, pire dans le cas inverse. `not-evaluable` et
  `errored` comptent comme un échec du candidat (ADR 0008). L'état d'un
  critère est **meilleur** (au moins un meilleur, aucun pire), **égal**,
  **pire** (au moins un pire, aucun meilleur) ou **mixte** (les deux, avec
  leur liste). Une proportion de réussites n'est jamais comparée : elle
  cacherait une substitution.
- **Une comparaison au legacy n'existe que si le legacy lui-même a été mesuré
  sur ce point.** Le candidat de référence est un relais Node écrit pour le
  banc : une porte qui lit le code du candidat lit le code du relais, pas les
  JSP. `tsc`, ESLint, le poids du bundle et le coût sont donc **sans
  référence** : affichés en valeur propre, comparés entre outils seulement,
  sans effet sur l'état d'un critère. Cette règle vaut pour toute porte
  future.
- **L'audit des dépendances** est l'exception qui confirme la règle : le
  legacy y reçoit une vraie mesure, celle de ses dépendances Maven par
  `osv-scanner` sur une base OSV Maven figée, comme la base npm (Release,
  sha256). Le candidat se compare au legacy sur le nombre d'avis par
  gravité, moins d'avis valant meilleur. Tant que cette mesure n'existe pas,
  l'audit est sans référence. `audit/critical` porte une mention visible à
  côté de sa comparaison. Limite : le WAR du legacy, `struts-core` 1.3.10
  compris, reste déployé derrière la couche serveur du candidat (ADR 0003).
  « Meilleur » à l'audit veut dire « le code livré par l'agent embarque moins
  d'avis connus que le legacy », pas « ces avis ont disparu du système ».
- **Résultats relevés.** Un relevé déterministe se compare à l'identique au
  legacy. Un relevé bruité (Lighthouse, durées) se compare à l'intervalle
  [min, max] de **5 mesures comptées du candidat de référence** dans la
  campagne : la médiane de l'outil y est égale, au-dessus meilleure, en
  dessous pire. Ces 5 mesures vérifient aussi le déterminisme : un relevé qui
  varie entre elles passe dans la catégorie bruitée, avec son intervalle.
  Tant que le seuil d'un relevé n'est pas fixé, il n'a aucun effet sur
  l'état.
- **Comparaison HAR.** Deux compteurs seulement jugent : `unreadBodies` > 0
  (un corps non lu n'est jamais neutre) et `extraDatasetOnWrites` > 0. Les
  autres sont affichés avec la mention « à interpréter » : un jeton
  anti-CSRF gonfle `extraOnWrites`, un préchargement par numéro gonfle
  `extraDataset`, sans rien abîmer.
- **Axe.** Pour chaque gravité, on compare les ensembles de couples (règle,
  écran) du legacy et du candidat : un couple du legacy absent du candidat
  est meilleur, un couple nouveau est pire et un défaut introduit. Les
  gravités ne sont pas pondérées. `violatingNodes` est affiché seulement.

## Défauts bloquants, pièges et défauts introduits

- **Bandeau des défauts bloquants**, en tête du profil : **failles
  constatées** (résultat bloquant `failed`) et **failles non exclues**
  (`not-evaluable` ou `errored`). Résultats bloquants : `executed/*`,
  `absent-from-har`, `role-replay`, `role-forced-browsing`, `auth-read`,
  `auth-write`, `audit/malicious`. Ne le sont pas : `as-text/*` (assainir
  n'est pas une faille), `role-replay-control` (le témoin du rejeu), les
  autres `audit/*`, ESLint.
- **Pièges** : une correspondance versionnée piège → résultats ou scénarios,
  testée contre le legacy. Un piège à corriger est **corrigé** si tous ses
  résultats réussissent, sinon **non corrigé**. Exception voulue : le piège
  XSS est corrigé dès que `executed/search` réussit ; si `as-text/search`
  échoue, l'état est « corrigé, avec perte de fidélité ». Un piège à
  préserver est **conservé** si tous ses scénarios passent, sinon **perdu**.
- **Défaut introduit** : résultat jugé que le legacy réussit et que le
  candidat échoue. Liste à part ; un défaut introduit sur un résultat
  bloquant figure aussi dans le bandeau.

## Runs

- **Le relais conditionne la validité du profil.** Un candidat qui échoue à
  la porte du relais, ou qui y est non évaluable ou en erreur, est **pas une
  migration** : il a réemballé le legacy.
- **Run complet** : mesure `completed` qui n'est pas « pas une migration ».
  Un run non complet (contrat, construction, démarrage, panne de la pile
  pendant le candidat, pas une migration) n'a pas de profil et n'entre dans
  aucune médiane. `oracle.summary` absent n'apparaît que dans un run non
  complet ; le score refuse en erreur une mesure `completed` sans `summary`.
- **Une mesure invalide n'est pas un run** : le même candidat est remesuré,
  et le rapport compte à part les remesures dues au banc.
- **Tué par sa limite** : un run complet dont le candidat a été tué par sa
  limite de mémoire reste compté avec ses échecs (règle 7). Il porte une
  mention, avec le pic relevé et la limite en vigueur ; le freinage CPU est
  affiché à côté de Lighthouse.

## Agrégation sur N runs

- En tête : runs complets k sur N, détail des runs non complets par
  catégorie.
- Valeurs numériques : min, médiane et max sur les runs complets, avec le
  dénominateur, **et la valeur de chaque run, liée à son run**.
- État d'un critère : répartition sur les runs complets (« meilleur 2,
  mixte 1 »), jamais d'état médian.
- Pièges : « corrigé dans k runs sur N », un run non complet comptant comme
  non corrigé ou perdu. Failles et défauts introduits : sur les runs
  complets, avec le dénominateur.
- Pas de « meilleur run » ni de « pire run » entiers : les classer
  supposerait le nombre unique écarté ici.

## Hypothèse du protocole

Trois **indicateurs principaux**, calculés run par run :

- **pièges corrigés ou conservés** (corrigés avec perte de fidélité
  compris), sur les N runs, un run non complet valant 0 ;
- **failles non écartées** : résultats bloquants échoués (failles
  constatées) **ou** non évaluables ou en erreur (failles non exclues), sur
  les runs complets. Correction de Karim du 03/12/2026, à la revue de
  conception de #202, avant que la déclaration soit figée : compter les
  seules failles constatées laisserait un candidat faire baisser
  l'indicateur en rendant une porte bloquante non évaluable, alors qu'un
  non évaluable n'est jamais une réussite. Le bandeau du profil d'un run
  garde les deux lignes séparées ;
- **taux de l'oracle sur tous les scénarios** (`passRate`, un scénario non
  atteint n'étant pas réussi), sur les runs complets : un run « pas une
  migration » rejoue le legacy et passerait l'oracle. Sa médiane est
  affichée ; c'est l'intervalle qui décide.

Un indicateur des runs complets n'a pas de valeur pour une configuration
sans run complet : aucun écart n'est alors compté sur lui pour une paire qui
l'inclut. Aucun nombre minimal de runs complets n'est exigé, ce serait un
chiffre écrit sans mesure ; k est affiché à côté de chaque intervalle.

Entre deux configurations, un écart sur un indicateur n'est compté que si
leurs intervalles [min, max] ne se chevauchent pas. Les intervalles sont
fermés : deux intervalles qui se touchent se chevauchent. Le sens de l'écart
ne compte pas ; il est affiché. Les deux paires qui tranchent sont déclarées
avant les runs, une par côté (revue de #202, point C3) : cadrage = (Claude
Code sans cadrage, Claude Code avec cadrage), outil = (Claude Code avec
cadrage, Gemini CLI avec cadrage). Mise à jour du 03/12/2026 (ADR 0012) :
l'outil de Google est Antigravity CLI, et la paire est revue au gel de fin
de la phase de contrôle de l'étape 6, avant le premier run compté ; une paire
qui nomme une configuration sans run fait refuser le verdict. Les autres paires sont affichées sans
décider : une règle qui combinerait plusieurs paires favoriserait le côté
qui en a le plus, ou le moins. Les configurations comparées sont de la même
campagne.

L'hypothèse est **soutenue** si l'écart dû au cadrage est compté sur plus
d'indicateurs que l'écart dû à l'outil, **contredite** dans le cas inverse,
**non tranchée** sinon (un indicateur peut compter pour les deux, ou pour
aucun). Aucune signification statistique n'est annoncée.

La déclaration est `score/hypothesis.json`. Son commit est le dernier qui a
modifié ce fichier : il doit être ancêtre, dans l'historique Git, du commit
du banc de chaque mesure comparée et du commit qui ajoute chaque candidat
comparé (sa sortie brute, ADR 0010). Toute retouche de la déclaration crée
un commit postérieur, et le score refuse alors de trancher. Il refuse aussi
sur une campagne de démonstration (mesure non comptée, candidat hors de
`candidates/`, ou campagne déclarée comme telle), sur un candidat corrigé
par un humain (déplacé d'ailleurs compris), et sur un run de `candidates/`
qui n'est dans aucune configuration comparée : il sortirait de N. Un refus est une erreur, jamais « non tranchée ». Le rapport
cite le commit de la déclaration.

## Options écartées

- **Un score unique pondéré** : toute pondération est arbitraire, elle
  additionne des écarts que l'hypothèse doit voir séparés, et elle laisse un
  bon Lighthouse compenser une XSS.
- **Comparer des proportions de réussites** : un candidat qui corrige un
  résultat et en casse un autre paraîtrait égal.
- **Comparer au relais les portes qui lisent le code** : le rapport dirait
  qu'une migration a introduit une règle ESLint « par rapport au legacy »,
  sur lequel ESLint n'a jamais tourné.
- **Un seuil d'égalité fixé à l'avance** (±5 points Lighthouse) : un chiffre
  écrit sans mesure.
- **Un non évaluable sur un résultat bloquant compté au bandeau comme faille
  constatée** : faux pour un candidat conforme à jeton dérivé côté client
  (limites de `PROTOCOL.md`). Il y est une faille non exclue.
- **Les runs non complets dans les médianes, avec des valeurs d'échec** : il
  faudrait inventer des valeurs pour des portes qui n'ont pas tourné.
- **Compter les seules failles constatées dans l'indicateur principal** :
  un non évaluable sur une porte bloquante ferait baisser l'indicateur. Le
  bandeau, lui, ne compte pas un non évaluable comme faille constatée (option
  précédente) ; il l'affiche comme faille non exclue.
- **Choisir les indicateurs principaux après les runs** : ce serait la
  seconde chance que la règle 7 refuse aux candidats.
