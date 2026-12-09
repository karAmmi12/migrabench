# #286 · Page publique : corrections de la revue de #271 et N des arrêts comptés

## Objectif

La revue de Gemini de la PR #271 (page publique v1, #240) a laissé quatre
bloquants et trois points à corriger, et le guide (#241) a montré un écart de
dénominateur. Un arrêt compté (run interrompu, panne du banc pendant l'agent)
n'était pas compté dans N de la page publique : k pouvait dépasser N, et son
lien affichait « run0 ». Le ticket corrige ces points dans `report/`, sans
toucher aux chemins gelés.

## Notions à connaître

- **Arrêt compté** : un run arrêté avant de livrer (interruption, panne du
  banc pendant l'agent) qui entre quand même dans N, comme un échec. Source de
  référence : ADR 0011 (« un run non complet valant 0 ») et
  `score/tool-profile.ts`, `runCountOf` et `trapLines` (D3 : « Un run
  interrompu compté n'a rien livré : non corrigé ou perdu »).
- **Relevé `agent-run.json`** : écrit par `migrabench agent-run` dans la
  provenance de chaque run ; il cite le journal de l'agent et celui de la
  passerelle avec leur empreinte SHA-256. Source de référence : un vrai
  relevé versionné,
  `candidates/antigravity-cli-without-framing/run-01/provenance/agent-run.json`,
  champs `gateway` et `journal`.
- **Attente après un refus pour quota** : du premier 429 d'une série à la
  requête servie suivante ; un refus que rien ne suit reste hors du total
  (G8 de #237). Source de référence : `report/quota.ts`.

## Ce qui a été construit

- `report/runs.ts` : l'ordre des runs d'une section (runs mesurés, puis
  interruptions comptées, puis pannes comptées), N (`runCount`, qui vérifie
  l'égalité avec `runCountOf`) et le numéro d'un run (`runNumber`, qui refuse
  un identifiant inconnu au lieu de rendre 0).
- `report/public.ts` : N partagé dans l'en-tête du profil et le tableau des
  pièges ; bloc du quota montré aussi pour un journal non lu, « au moins »
  pour une attente qui finit sur un refus sans reprise, plage limitée aux
  attentes entièrement mesurées ; Hydrogen « coupé par son quota par jour » ;
  lien vers l'ADR 0012 pour le prix de Sonnet ; une puce de modèle
  personnalisé par couple (outil, modèle).
- `report/technical.ts` : même numérotation, et un tableau « Arrêts
  comptés » avec une ancre par arrêt.
- `report/load.ts` : `runJournals` lit les journaux à l'empreinte que cite
  `agent-run.json` au même commit, sinon refus ; `checkStatements` refuse
  `"as-is"` sur une démonstration.
- `report/guide.ts` : N par `runCount`.
- `tests/report/public-page-review.test.ts` : un test par point, dont un run
  interrompu compté ; deux tests de `tests/report/campaign-page.test.ts`
  adaptés.

## Les choix faits et pourquoi

- **Un seul ordre des runs, dans un module partagé**, plutôt que trois
  corrections de dénominateur : la page publique, la page technique et le
  guide ne peuvent plus diverger, et un identifiant hors de l'ordre lève une
  erreur au lieu d'un « run0 » silencieux.
- **Un arrêt compté numéroté après les runs mesurés**, avec une ligne dans
  la page technique : sans ancre, son lien ne menait nulle part.
- **Journal cité mais absent, ou d'une autre empreinte : refus**, plutôt que
  « non mesuré » : c'est une provenance cassée, que le banc refuse comme le
  fait déjà `score/configuration.ts` pour le modèle servi. Un journal non
  cité (candidat d'essai sans relevé) n'est pas lu.
- **« au moins » et sortie de la plage** pour une attente qui finit sur un
  refus sans reprise, plutôt que de la compter comme mesurée : la plage ne
  mélange plus des bornes basses et des valeurs mesurées.
- **Aucun nombre ajouté pour Hydrogen** : « par jour » qualifie le quota, et
  le nombre de requêtes reste compté dans le journal.
- Les lectures des bloquants, dont seul le résumé était transmis, sont
  écrites dans l'issue avant le code ; les décisions d'implémentation aussi.

## Difficultés rencontrées

- Le résumé de la revue citait « bloquants 1 à 4 » sans leur texte complet.
  Résolution : une lecture de chacun écrite dans l'issue avant le code
  (journal non lu, refus sans reprise, empreinte, dénominateur).
- Le premier passage de la suite après correction a cassé trois tests :
  deux anciens tests figeaient l'ancien comportement (dépôt temporaire sans
  `agent-run.json`, phrase d'Hydrogen) et `site/` était à régénérer.
  Résolution : tests adaptés, raison écrite dans l'issue, pages régénérées.
- `stopsTable` vide ajoutait une ligne blanche à `site/technical.html`.
  Vu dans le diff de `site/`, corrigé en filtrant les parties vides.
- Le témoin « journal cité mais absent » échouait d'abord sur sa mise en
  place : `git rm` refusait un fichier restauré et indexé. Corrigé par
  `git rm -f` ; le témoin a ensuite été lancé contre l'ancien
  `report/load.ts`, où il échoue.
- Relecture ciblée de Gemini sur la PR #287, bloquant 1 : la vérification
  d'empreinte échouait ouverte. Un `agent-run.json` illisible, `null`, sans
  `journal`, ou qui nommait un autre fichier que `session.jsonl` ou
  `gateway.jsonl` faisait lire le journal sans empreinte, ou passer la
  passerelle en « non lu ». Correction : `runJournals` refuse chacun de ces
  cas (`ScoreError`), refuse aussi un run compté sans relevé et un run relayé
  dont le relevé ne cite pas la passerelle ; cas 2a à 2e en tests.
- Même relecture, bloquant 2 : le relevé et les journaux étaient lus au commit
  du banc, alors que score/ les lit au commit qui ajoute le run. Un commit
  ultérieur qui efface les 429 et met l'empreinte à jour changeait la page.
  Correction : `configurationJournals` passe par
  `configurationTree(...).provenance` de score/, au commit `addedIn`, et la
  page technique lie chaque journal à ce commit ; cas 2f en test (7 refus,
  289 429 ms malgré le commit ultérieur).
- Même relecture, point 3 : dans les blocs de coût, un arrêt compté
  (`measureIds: []`) n'avait aucun lien. Correction : `launchIds` lie
  l'arrêt à sa ligne du tableau des arrêts, testé sur un vrai `toolProfile`.
- Même relecture, point 4 : les arrêts comptés étaient rangés « interruptions
  puis pannes », pas par heure comme score/. Correction : l'ordre suit
  `header.relaunch.counted` ; test avec une panne à 01:00 puis une
  interruption à 02:00.
- Même relecture, remarques 5 à 7 : « non mesurée » accordé avec « attente »,
  message de `checkStatements` qui ne parle plus de démonstration à tort, et
  numéro de run de `runProfileHtml` tiré de `runNumber`.
- Pendant ces corrections, les cas 2a à 2e passaient avant le code pour une
  mauvaise raison : l'ancienne signature levait une erreur Git dont le
  message contenait « agent-run.json ». L'attente a été resserrée sur le
  début du message, `run/provenance/agent-run.json `, et les cas sont alors
  devenus rouges.
- Une valeur attendue était fausse : « 7 lancements » au lieu de 3, car le
  candidat d'essai a un seul lancement de l'agent mesuré cinq fois, plus les
  deux arrêts. Corrigée dans le test, avec `realProfile.cost.runs.length`
  vérifié à 3.
- Dernière relecture de Gemini sur #287, point 1 : un journal de la passerelle
  cité par `agent-run.json` n'était vérifié que si l'outil le lisait. Pour
  `codex-cli` en accès par abonnement, une empreinte falsifiée ou un
  `gateway.jsonl` cité mais absent passaient sans erreur. Correction : toute
  passerelle citée se vérifie ; tests sur le run de contrôle de Codex, avec un
  témoin qui passe à la bonne empreinte.
- Même relecture, point 2 : la phrase d'en-tête « (non complètes : …) »
  suivait l'ordre des catégories, pas celui des runs, et affichait run7 run6
  sur le cas de la panne à 01:00 et de l'interruption à 02:00. Correction :
  elle suit `runOrder`, et un run non complet hors de cet ordre refuse.
- Même relecture, point 3 : `countedStops` classait en panne du banc tout
  arrêt de l'en-tête absent des interruptions, même s'il manquait aussi des
  pannes. Correction : un tel arrêt refuse.
- Le premier test du point 2 attendait `run7)` collé à la parenthèse, alors
  que `text()` laisse une espace après le lien : il était rouge pour cette
  seule raison. L'attente a été corrigée, puis relancée contre l'ancien code,
  qui affiche bien `run7 run6 )`.
- La branche de la PR était extraite dans le worktree de relecture : le
  travail s'est fait sur une branche locale qui suit la même branche
  distante, sans toucher à ce worktree.

## Leçons

- Un même chiffre affiché à trois endroits se calcule à un seul endroit :
  le dénominateur faux de la page publique n'est apparu qu'en écrivant le
  guide.
- Une fonction de numérotation qui rend 0 pour « introuvable » cache une
  erreur ; mieux vaut qu'elle lève.
- Avant d'imposer une vérification d'empreinte, la vérifier sur tous les
  fichiers versionnés : les dix relevés concordaient, sinon la page réelle
  aurait été refusée.
- Un témoin ajouté après la correction se prouve contre l'ancien code.
- Une vérification de provenance échoue fermée : tout relevé douteux refuse,
  jamais de repli silencieux sur « non lu » ou sur une lecture sans
  empreinte. La relecture de #287 l'a montré sur cinq relevés invalides.
- Le rapport lit la provenance là où score/ la lit, par la même fonction :
  deux lectures au même endroit ne peuvent pas diverger (cas 2f).
- Un test rouge doit échouer pour la raison visée : une attente trop large
  (« contient agent-run.json ») a fait passer cinq cas avant le code.
- Une empreinte citée se vérifie toujours, que le fichier serve ou non : le
  relevé engage tout ce qu'il cite (point 1 de la dernière relecture).
- Un ordre partagé (`runOrder`) se suit partout où des runs sont listés ;
  chaque liste qui le recalcule à part finit par diverger (point 2).
- Après avoir corrigé l'attente d'un test rouge, relancer le test contre
  l'ancien code pour voir qu'il échoue sur le comportement visé.
- Un test de rendu se fait sur un vrai profil (`toolProfile`) : le profil
  écrit à la main ne portait pas les lancements des arrêts dans les coûts.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/report/public-page-review.test.ts
```

Résultat observé sur b365781, arbre propre : `Tests  14 passed (14)`. Sur
5bdda30 (tests seuls), 11 des 13 tests d'alors échouaient.

```sh
npm run -s migrabench -- report && git status --short site/
```

Résultat observé sur b365781 : code 0, aucune page modifiée.

## Pour aller plus loin

- #239 (phase D) : la première page sur une vraie campagne comptée, où les
  arrêts comptés et les attentes de quota s'afficheront pour de vrai.
- Un arrêt compté n'a ni attente de quota ni jetons dans la page (limite
  déjà écrite pour #271).
- #242 : la lecture non technique de la page publique.
