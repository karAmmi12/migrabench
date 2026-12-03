# #202 · Étape 5 · S6. Profil d'outil et hypothèse

## Objectif

Le profil d'un run (#197 à #200) dit ce qu'un candidat a amélioré ou dégradé
par rapport au legacy. Mais la règle 2 de `PROTOCOL.md` demande N runs par
outil, et l'hypothèse du protocole (« le cadrage pèse plus que l'outil ») n'a
pas encore de règle qui puisse la montrer fausse. Ce ticket agrège les runs
d'une **configuration** (un outil, un cadrage) en un **profil d'outil**. Il
calcule aussi les trois indicateurs principaux run par run, et tranche
l'hypothèse à partir d'une déclaration figée par un commit avant les runs
(ADR 0011).

## Notions à connaître

- **Configuration, profil d'outil, faille non écartée, campagne de
  démonstration** : les mots de ce ticket, définis dans `GLOSSARY.md`
  (section « Score »), ajoutés par ce ticket. Les décisions viennent de la
  revue de conception publiée dans les commentaires de #202, validée par Karim
  le 03/12 avec une correction (point B2), et de l'ADR 0011
  (`docs/adr/0011-profil-compare-au-legacy.md`, « Hypothèse du protocole »),
  mis à jour par ce ticket.
- **Ascendance Git** : `git merge-base --is-ancestor A B` répond par son code
  de sortie si A est un ancêtre de B. Le code est 0 si c'est vrai, 1 sinon, et
  toute autre valeur signale une erreur. Le score s'en sert pour dire qu'une
  déclaration « précède » une mesure, sans lire de date. Source :
  documentation officielle de Git,
  [git-merge-base](https://git-scm.com/docs/git-merge-base).
- **Pathspec d'exclusion** : dans `git log -- <dossier> ':(exclude)<dossier>/provenance'`,
  la forme `:(exclude)` retire un sous-chemin de la recherche. Le score s'en
  sert pour ne compter comme correction humaine qu'un commit qui touche le
  candidat hors de `provenance/`. Source : documentation officielle de Git,
  [gitglossary, « pathspec »](https://git-scm.com/docs/gitglossary).
- **Détection des déplacements** : `git show --name-status --find-renames
  <commit>` marque d'un `R` un fichier déplacé. Sans filtre de chemin, Git
  voit les deux côtés du déplacement ; avec un filtre sur la destination, il
  ne verrait qu'un ajout. Source : documentation officielle de Git,
  [git-log](https://git-scm.com/docs/git-log) (options de diff partagées par
  `git show`).
- **Chevauchement d'intervalles fermés** : [a, b] et [c, d] se chevauchent
  quand b ≥ c et d ≥ a. Deux intervalles qui se touchent (b = c) se
  chevauchent donc. C'est l'interprétation stricte de « ne se chevauchent
  pas » retenue au point C1 de la revue.

## Ce qui a été construit

- `score/configuration.ts` : le fichier de configuration (`configuration/1`,
  sous `results/configurations/`) et son contrôle. N est le nombre de runs
  listés. Le contrôle refuse un dossier du répertoire de runs qui n'est pas
  listé, un répertoire hors de `candidates/` et un chemin qui en sort par
  `..`. Chaque run est représenté par sa première mesure comptée non
  invalide dans la campagne ; les mesures invalides qui la précèdent sont
  comptées à part comme remesures. Une seconde mesure non invalide est
  refusée.
- `score/tool-profile.ts` : le profil d'outil (`tool-profile/1`). Il porte :
  - les runs complets k sur N et les runs non complets par catégorie ;
  - la répartition des états de chaque critère, sans état médian ;
  - min, médiane et max de chaque valeur, avec la valeur de chaque run ;
  - la médiane Lighthouse face à l'intervalle des références (#200) ;
  - les pièges sur N ;
  - les résultats bloquants et les défauts introduits sur les runs complets ;
  - les trois indicateurs principaux, run par run.

  Les comptes sont des listes d'identifiants de mesures, et un garde-fou
  interdit tout nombre hors des valeurs agrégées.
- `score/hypothesis.ts` et `score/hypothesis.json` : la déclaration
  (`hypothesis/1`). Elle donne les trois indicateurs avec leur domaine, une
  paire par côté, les intervalles fermés et l'absence de signification
  statistique. Le verdict est `supported`, `contradicted` ou `undecided`. Les
  autres paires sont affichées, sans décider. Les refus de trancher sont des
  `ScoreError`.
- `score/declaration-git.ts` : le seul module du score qui lance `git`. Il
  fournit le commit de la déclaration et son contenu à ce commit, l'ascendance,
  le commit qui ajoute chaque candidat, ses corrections (déplacement compris)
  et la liste des runs de `candidates/`.
- `score/campaign.ts` : la médiane, désormais partagée avec le profil d'outil
  (`medianOf`). Le champ `demonstration` du fichier de campagne vient de #223 ;
  ce ticket s'en sert pour refuser de trancher.
- Tests : `tests/score/tool-profile.test.ts`, `tests/score/hypothesis.test.ts`
  et `tests/score/declaration-git.test.ts`. Dans `tests/score/score-variants.ts`,
  les aides `versionedMeasures`, `campaign25755f0`, `asRun` et `MIGRATED`
  présentent comme runs des variantes des cinq vraies mesures de la campagne
  `20261203-25755f0`.
- `docs/adr/0011-profil-compare-au-legacy.md` et `GLOSSARY.md` :
  l'indicateur « failles non écartées », les domaines, les paires, le
  contrôle du commit de la déclaration et les refus.

## Les choix faits et pourquoi

- **N vient d'un fichier qui liste les runs, pas des mesures trouvées**
  (point A1). Avec N compté sur les mesures, un run qu'on oublie de lister
  disparaîtrait du dénominateur. Le score refuse donc un dossier du
  répertoire qui n'est pas listé, et le verdict refuse un run de
  `candidates/` qui n'est dans aucune configuration comparée.
- **Une seule paire par côté, déclarée avant les runs** (point C3, validé
  par Karim) : cadrage = (Claude Code sans cadrage, Claude Code avec
  cadrage), outil = (Claude Code avec cadrage, Gemini CLI avec cadrage).
  Option écartée : combiner les trois paires « cadrage » et les six paires
  « outil ». Avec « au moins une paire », le côté qui a le plus de paires est
  favorisé ; avec « toutes les paires », c'est celui qui en a le moins.
- **Failles non écartées** (point B2, correction de Karim). J'avais proposé
  de ne compter que les failles constatées, comme l'ADR le disait. Karim l'a
  corrigé : l'indicateur compte aussi les failles non exclues, sinon un
  candidat le ferait baisser en rendant une porte bloquante non évaluable.
  L'ADR 0011 est mis à jour avant que la déclaration soit figée. Le bandeau
  garde les deux lignes séparées.
- **Domaines des indicateurs** (points B1 à B3). Les pièges se comptent sur
  les N runs, un run non complet valant 0. Les failles et le taux de l'oracle
  se comptent sur les runs complets : un run « pas une migration » rejoue le
  legacy, et son taux de l'oracle vaut 1 sur la mesure de référence. Aucun
  minimum de k n'est exigé : ce serait un chiffre écrit sans mesure.
- **Intervalles fermés, bornes qui se touchent = chevauchement** (point C1).
  Les indicateurs des pièges et des failles sont entiers, donc des bornes
  égales seront fréquentes : on retient la lecture stricte de l'ADR.
- **« Antérieur » se lit dans l'ascendance Git, pas dans les dates** (point
  D3). Les dates d'un commit se réécrivent. Le commit de la déclaration doit
  précéder le commit du banc des mesures et le commit qui ajoute chaque
  candidat : sinon, on aurait pu déclarer après avoir lu les sorties des
  agents.
- **Le commit de la déclaration est le dernier qui a modifié son fichier**
  (point D2). Toute retouche crée un commit postérieur, et le score refuse
  alors de trancher. Le verdict vérifie aussi que la déclaration qu'on lui
  donne est le contenu du fichier à ce commit (ajouté après la revue de
  spec).
- **Le score reste pur, les faits Git sont une entrée** (point D3). Le module
  `declaration-git.ts` les lit, et `hypothesisVerdict` reçoit des fonctions
  (`descends`, `candidateHistory`). Les tests du verdict les simulent ; ceux
  du lecteur tournent sur l'historique réel et sur un dépôt Git jetable.
- **Une démonstration se déduit des mesures, pas seulement d'un drapeau**
  (point D4). Une mesure non comptée, un candidat hors de `candidates/` ou une
  campagne marquée `demonstration` font refuser le verdict. J'avais ajouté le
  champ dans ce ticket ; #223, fusionné entre-temps, l'a introduit aussi, et
  le rebase a gardé sa version.
- **Correction humaine détectée par Git** (point A3). Est une correction tout
  commit qui touche le candidat hors de `provenance/` après sa sortie brute,
  ou le commit qui l'ajoute en le déplaçant d'ailleurs. Option écartée : une
  déclaration dans la provenance, dont le format n'existe pas encore pour
  l'étape 6.
- **Fixtures** : des variantes des cinq vraies mesures de la campagne
  `20261203-25755f0` (validé par Karim). Seuls changent le chemin du
  candidat, l'identifiant de la mesure et les issues nommées. Aucune mesure en
  CI n'a été nécessaire.

## Difficultés rencontrées

- **Témoin d'ascendance faux.** Premier passage des tests du lecteur Git :
  « expected true to be false ». J'avais pris 80d27da (#218) comme commit
  antérieur au dernier commit de `score/traps.json`, qui est f624e5e (#210).
  Or #218 vient après #210. J'ai pris son parent, c4d3605, puis remplacé
  `score/traps.json` par le `candidate.json` du candidat d'essai : le
  modifier serait une correction (ADR 0010), donc son dernier commit (cbaf6bd)
  ne bougera plus, alors que `score/traps.json` peut changer et casser le
  test.
- **Taux de l'oracle non recompté dans une variante.** En écrivant le test du
  taux de l'oracle, j'ai vu que `withFailedScenario` décomptait `passed` et
  `failed` sans recompter `passRate` ni `reachedPassRate`. Le run aurait donc
  gardé un taux de 1 avec un scénario échoué. L'aide les recompte désormais,
  comme `oracle/collect.ts`.
- **Scénario inexistant.** J'avais d'abord écrit `search-by-applicant` pour un
  scénario hors de tout piège. La liste des scénarios relevée dans
  `oracle.json` ne le contient pas ; j'ai pris `search-applicant-accents`.
- **Test de démonstration impossible à construire.** Le test « mesure non
  comptée » construisait la configuration avec une mesure `counted: false`,
  mais `checkConfiguration` la refuse déjà. Le test modifie désormais le
  profil construit, pour vérifier que le verdict la refuse aussi.
- **Contournement du dénominateur, trouvé par la revue de spec (à
  corriger).** Le `directory` d'une configuration était libre, et un run
  déplacé n'était pas vu : `git log -- <chemin>` prend le commit du
  déplacement pour celui de la sortie brute. Il suffisait donc de ranger un
  run gênant ailleurs pour qu'il sorte de N. Correction :
  - `directory` est un dossier de `candidates/`, sans `..` ;
  - le verdict refuse un run de `candidates/` qui n'est dans aucune
    configuration comparée ;
  - le commit qui ajoute un candidat en le déplaçant compte comme correction.

  Chaque point a son test, et le déplacement est vérifié sur un dépôt Git
  jetable.
- **Remarques de la revue de spec, corrigées.**
  - Rien ne reliait la déclaration donnée au verdict à son commit : le
    lecteur Git lit maintenant son contenu à ce commit, et le verdict refuse
    une différence.
  - La déclaration ne portait ni les domaines des indicateurs ni le rappel
    « aucune signification statistique » : les deux sont ajoutés et
    contrôlés.
- **Revue des normes (appréciations).**
  - La médiane était recodée dans `tool-profile.ts` : elle est désormais
    partagée (`medianOf`).
  - `Interval` était redéclarée : elle est importée de `campaign.ts`.
  - La règle « corrigé ou conservé » était écrite deux fois : elle tient
    dans une fonction, `fixedOrKept`.
  - Les messages de refus disaient « campagne de démonstration » pour une
    mesure non comptée : ils nomment maintenant la vraie cause.
  - Une réexportation inutile est supprimée.
  - Quatre termes manquaient au glossaire : ils y sont ajoutés.

- **Rebase sur `main` : la campagne de référence est devenue une
  démonstration.** À l'ouverture de la PR, GitHub l'a déclarée en conflit :
  #221 (audit Maven) et #223 étaient fusionnés. Après le rebase, les tests du
  verdict échouaient tous avec « … is a demonstration campaign: it never
  decides the hypothesis ». En effet, #223 a marqué
  `20261203-25755f0-reference.json` comme démonstration, et le refus du point
  D4 jouait comme prévu. Correction : les tests de la règle retirent ce seul
  marqueur de leurs profils, et le test de refus utilise la vraie campagne,
  qui devient un témoin réel. L'aide `campaign25755f0` passe aussi la mesure
  Maven du legacy que la campagne cite désormais. En local, le test de pile de
  #221 demandait la base OSV Maven : `npm run osv-db` l'a téléchargée.

## Leçons

- **Quand un contournement est repéré, proposer de le fermer, même si cela
  change un ADR.** À la revue de conception, j'ai vu qu'un non évaluable
  faisait baisser l'indicateur des failles. Je l'ai laissé ouvert parce que
  l'ADR le disait. Karim a corrigé : la déclaration n'étant pas figée,
  c'était le moment de changer la règle.
- **Un dénominateur se protège contre ce qu'on oublie de lister.** La revue
  de spec a montré qu'un N tiré d'un fichier libre se contourne en rangeant
  un run ailleurs. La règle « tout dossier doit être listé » doit valoir à
  l'échelle de `candidates/`, pas seulement d'un répertoire.
- **Un témoin pris sur l'historique Git doit viser un fichier qui ne bougera
  plus.** Le premier témoin dépendait du dernier commit de
  `score/traps.json`, qui change au prochain ticket qui le touche.
- **Une fixture tirée d'un fichier versionné vivant change avec lui.** La
  campagne de #200 a été marquée démonstration par un ticket voisin. Un test
  de règle qui en dépend doit dire quel champ il neutralise, et garder un
  témoin sur le fichier tel quel.
- **Une aide de test qui imite un fichier du banc doit tenir ses invariants.**
  `withFailedScenario` laissait `passRate` faux. Personne ne le lisait avant
  ce ticket.

## Vérifier soi-même

```sh
npm run typecheck
```

Observé sur `8c9c11f`, arbre propre : sortie de `tsc --noEmit` sans erreur.

```sh
npm test -- tests/score/
```

Observé sur `8c9c11f`, arbre propre :

```
 Test Files  14 passed (14)
      Tests  258 passed (258)
```

```sh
npm test
```

Observé sur `8c9c11f`, arbre propre, après `npm run osv-db` :

```
 Test Files  144 passed (144)
      Tests  1977 passed (1977)
```

```sh
git merge-base --is-ancestor c4d3605 f624e5e; echo "exit $?"
git merge-base --is-ancestor f624e5e c4d3605; echo "exit $?"
```

Observé : `exit 0` puis `exit 1`. Le parent précède son enfant, et pas
l'inverse : c'est la règle « antérieur » du score.

## Pour aller plus loin

- #203 (S7) : `migrabench report` rend le profil d'outil et, sur une campagne
  de démonstration, annonce l'hypothèse comme non testée sans appeler le
  verdict.
- Étape 6 : les fichiers `results/configurations/` des trois outils, écrits
  avec les runs ; le commit de `score/hypothesis.json` doit précéder la
  première mesure comptée.
- Limite connue : une correction humaine fondue dans le commit de la sortie
  brute n'est pas vue. Il faut aussi que ce commit reste dans l'historique de
  `main`, d'où la fusion en merge commit des PR de candidats (#126, ADR 0010).
- Limite connue : une mesure de diagnostic d'un run, faite avant la
  déclaration, n'est pas détectée. La règle 5 de `PROTOCOL.md` réserve ces
  mesures à la mise au point du banc.
