# #241 · Étape 6 · S9. Guide v1

## Objectif

Le jalon 6 bis publie, à côté de la page publique, un guide en deux parties :
« Migrer avec un agent » et « Vérifier une migration faite par un agent ».
Chaque recommandation y porte un identifiant stable, un niveau de preuve
(mesuré, observé, piste) et une source. Le ticket fait contrôler et rendre ce
guide par le générateur du rapport : aucun nombre écrit à la main, aucun
choix d'outil, et les chiffres « mesurés » lus dans les résultats de la
campagne. La PR ne ferme pas l'issue : le contenu mesuré arrive avec la
phase D (#239).

## Notions à connaître

- **Niveaux de preuve du guide** : « mesuré » (runs comptés d'une campagne
  qui n'est pas de démonstration), « observé » (fiche, rétro, PR), « piste »
  (non testé). Source de référence : la spec de l'étape 6, section
  « Guide v1 », et son amendement du 09/12
  (`docs/specs/06-campagne-as-is.md`), et `docs/PLAN.md`, étape 6 bis.
- **k sur N d'un piège** : pour une configuration, le nombre de runs où le
  piège est corrigé ou conservé, sur N runs ; N compte aussi les runs
  interrompus et les pannes du banc pendant l'agent (ADR 0011, « pièges
  corrigés ou conservés … un run non complet valant 0 »). Source de
  référence : `score/tool-profile.ts`, `runCountOf` et `trapLines`.
- **Classes de caractères Unicode des expressions régulières** : avec le
  drapeau `u`, `\p{N}` reconnaît tout caractère numérique (chiffres arabes
  orientaux, fractions, chiffres romains Unicode), là où `\d` ne voit que
  `0` à `9`. Source de référence : exécution dans la session avec le Node de
  `.nvmrc` (22.23.5) : `/\p{N}/u.test("Ⅳ")`, `/\p{N}/u.test("½")` et
  `/\p{N}/u.test("٣")` rendent `true`, `/\d/.test("٣")` rend `false`.
- **`in` et `Object.hasOwn`** : `"constructor" in {a: 1}` est vrai, car `in`
  suit la chaîne des prototypes ; `Object.hasOwn({a: 1}, "constructor")` est
  faux. Source de référence : la même exécution dans la session.
- **Ancres des titres Markdown sur GitHub** : un titre devient une ancre en
  minuscules, ponctuation retirée, espaces en tirets, accents gardés. Source
  de référence : le HTML rendu par GitHub pour les fichiers du dépôt
  (`gh api -H "Accept: application/vnd.github.html+json"
  repos/karAmmi12/migrabench/contents/<fichier>`), qui donne par exemple
  `user-content-règles-adoptées-pendant-létape`.

## Ce qui a été construit

- `report/guide.ts` : lit `docs/guide/*.md`, découpe chaque partie en
  paragraphes, reconnaît les recommandations à leur ligne de déclaration
  `{#identifiant · niveau · catégorie · source ; source}`, contrôle le guide
  (`guideProblems`) et le rend (`renderGuidePages`). Un guide fautif lève
  `GuideError` avec tous ses manquements. Pour un « mesuré », le générateur
  ajoute le tableau k sur N de toutes les configurations, dans l'ordre de la
  page publique, avec les causes des runs non complets et le périmètre
  (AS-IS, budget nul, legacy, campagne, commit du banc).
- `report/generate.ts` : les pages du guide passent par `report/guide.ts`
  au lieu du rendu Markdown seul.
- `report/wording.ts` : `NOT_COMPLETE_WORDING`, la cause de chaque catégorie
  de run non complet. `report/html.ts` : `inline` exporté.
- `docs/guide/migrer.md`, `docs/guide/verifier.md` : le contenu v1, au
  niveau « observé » et « piste », sans aucun « mesuré » avant la phase D.
  `docs/guide/retired-ids.json` : les identifiants retirés, vide.
- `site/guide/` : les deux pages générées par `migrabench report`.
- `tests/report/guide.test.ts` : soixante tests du contrôle et du rendu ;
  `tests/report/report.test.ts` attend les deux pages du guide.
- `docs/specs/06-campagne-as-is.md` : amendement daté du 09/12 qui reprend
  les décisions de la revue de conception.

## Les choix faits et pourquoi

- **Ligne de déclaration en tête de paragraphe**, plutôt qu'une liste de
  métadonnées à part : la phrase et sa source restent ensemble, et tout
  paragraphe sans déclaration est contrôlé comme texte libre (A1). Écarté :
  un fichier de recommandations en JSON, que le générateur aurait dû
  mélanger au texte.
- **Contrôle mécanique du texte de l'auteur**, quelle que soit la catégorie
  déclarée (décision de Karim sur D1) : noms d'outils, de fournisseurs, de
  modèles et de configurations, verbes de préférence, mots du cadrage. Une
  catégorie fausse ne fait donc pas passer un choix d'outil.
- **Nombres à la lecture la plus stricte** (décision de Karim sur C1) :
  chiffres de toute écriture, `%`, nombres en lettres français et anglais,
  ordinaux en « -ième », chiffres romains, y compris dans le code et dans les
  titres. « un » et « une » restent permis, ce sont des articles.
- **Clé d'un « mesuré » : un piège seulement en v1**. Les indicateurs de
  l'ADR 0011 sont refusés, car une comparaison mesurée est impossible en v1
  (D3). Écarté : les accepter dès maintenant, sans règle d'écart comptée.
- **N = runs mesurés et arrêts comptés** (`runCountOf`), avec la cause de
  chaque run non complet (décision de Karim sur B5). Écarté : le nombre de
  mesures, que prend la page publique, et qui ne compte pas les arrêts.
- **Le cadrage au seul niveau « piste »**, pas « observé » : lecture stricte
  de la décision de Karim (« autorisé comme piste »). Le générateur écrit
  « Hypothèse, non testée ».
- **Le verbe « aider » refusé** parce que c'est aussi le nom d'un outil :
  la liste reste stricte, et la phrase du guide qui l'employait a été
  reformulée.
- Chaque décision prise seule est écrite dans l'issue, dans le commentaire
  « Décidé seul pendant l'implémentation ».

## Difficultés rencontrées

- `npm run typecheck` a refusé `constructor(readonly problems …)` dans
  `GuideError` : « TS1294: This syntax is not allowed when
  'erasableSyntaxOnly' is enabled ». Cause : une propriété déclarée dans les
  paramètres du constructeur produit du code, ce que Node ne retire pas en
  exécutant du TypeScript. Résolution : un champ déclaré, affecté dans le
  constructeur.
- Le premier contrôle du vrai guide a refusé « pourrait l'aider à en
  préserver le comportement » : « aider » est aussi le nom d'un outil de la
  liste. Résolution : phrase reformulée (« lui permettre de »).
- La revue faite dans la session (normes, puis spec) a trouvé trois défauts,
  chacun avec un test rouge d'abord (trois échecs sur soixante tests),
  puis corrigé :
  - un niveau `constructor` passait le contrôle, car `in` lit la chaîne des
    prototypes ; corrigé par `Object.hasOwn` ;
  - le dossier d'un run (`candidates/…/run-01`) était refusé comme non
    versionné, car `git ls-files` ne liste que des fichiers ; un dossier est
    accepté s'il contient un fichier suivi ;
  - une ancre sur un fichier qui n'est pas du Markdown était ignorée sans
    rien dire ; elle est maintenant refusée.
- En relisant la page publique pour aligner N, un écart est apparu dans
  `report/public.ts` (`trapsTable`) : `n = section.measures.length` ne compte
  pas les arrêts comptés, que `notFixedOrLost` contient. Non corrigé ici,
  signalé dans l'issue et la PR.

## Leçons

- Un contrôle de vocabulaire bute sur les homonymes : « aider » est un verbe
  et un outil. Garder la liste stricte et reformuler le texte reste plus sûr
  qu'une exception, qui rouvrirait un contournement.
- Tester une valeur inattendue (`constructor`), pas seulement une valeur
  fausse : `in` laisse passer tout ce qu'hérite un objet.
- Écrire un contrôle à côté d'un autre affichage du même chiffre oblige à
  les relire ensemble : c'est en alignant N du guide sur la page publique que
  son écart est apparu.
- Une règle sur un outil externe se vérifie sur sa sortie réelle : les
  ancres de GitHub ont été lues dans son HTML rendu, pas supposées.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/report/guide.test.ts
```

Résultat observé sur 8a8a41b, arbre propre : `Tests  60 passed (60)`.

```sh
npm run -s migrabench -- report && git status --short site/
```

Résultat observé sur 8a8a41b : code 0, aucune page modifiée sous `site/`.

```sh
gh api -H "Accept: application/vnd.github.html+json" repos/karAmmi12/migrabench/contents/docs/formation/retros/etape-3.md | grep -o 'id="user-content-règles[^"]*"'
```

Résultat observé : `id="user-content-règles-adoptées-pendant-létape"`.

## Pour aller plus loin

- #239 (phase D) : le fichier de campagne comptée, puis les premiers
  « mesurés » du guide, sans changer le code.
- `report/public.ts` : compter les arrêts dans N du tableau des pièges,
  comme le guide.
- #242 : la lecture non technique, qui porte sur la page publique.
- L'étape 7 (cadrage) : les deux pistes de cadrage du guide deviennent
  mesurables.
