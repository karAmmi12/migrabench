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
