# #294 · Guide v1 : corrections de la revue externe de #284

## Objectif

Le guide v1 (#241, PR #284) contrôle mécaniquement le texte de l'auteur :
pas de nombre écrit à la main, pas de nom d'outil, pas de verbe de
préférence, pas de cadrage hors « piste ». Une revue externe faite sur
`79fb6be` a montré que ce contrôle lisait le Markdown brut et se contournait
par du gras, du code, un lien, un accent décomposé ou un caractère
invisible. Elle a aussi trouvé un conseil possible sans déclaration, un
« mesuré » accepté sans aucun run et un tableau « mesuré » plus pauvre que la
page publique. Le ticket ferme ces trous, corrige deux sources de
`docs/guide/migrer.md` et complète l'amendement de la spec 06.

## Notions à connaître

- **Normalisation Unicode NFC** : un même caractère accentué peut s'écrire
  en un point de code (`é`) ou en deux (`e` puis l'accent combinant). Une
  expression régulière qui cherche « zéro » ne voit pas la seconde forme ;
  la normalisation NFC ramène les deux à la première.
  [UAX #15, Unicode Normalization Forms](https://unicode.org/reports/tr15/) ;
  en JavaScript, [`String.prototype.normalize()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/normalize).
- **Catégorie Unicode `Cf` (format)** : des caractères invisibles à
  l'écran, comme l'espace sans chasse (U+200B) ou le trait d'union
  conditionnel (U+00AD), qui coupent un mot pour une expression régulière
  sans le couper pour la lectrice. L'espace insécable (U+00A0) n'en est pas.
  [Échappement `\p{…}`, MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Unicode_character_class_escape).
- **Adresses `javascript:`** : un lien dont l'adresse commence par
  `javascript:` exécute du code au clic. Un générateur de pages ne laisse
  passer que `http(s)` et les chemins relatifs.
  [javascript: URLs, MDN](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Schemes/javascript).
- **Niveaux d'une recommandation du guide** (mesuré, observé, piste) et
  catégories : définis dans la section « Guide v1 » de
  `docs/specs/06-campagne-as-is.md` (source de référence du dépôt).

## Ce qui a été construit

- `report/guide.ts` :
  - le texte de l'auteur est contrôlé **tel que la page l'affiche** : Markdown
    rendu par `renderGuide`/`inline`, balises retirées, entités décodées,
    caractères `\p{Cf}` retirés, normalisé NFC. Un caractère invisible est
    refusé à part ;
  - les noms (outils, modèles, modèles annexes et servis, identifiants de
    configuration, `TOOL_WORDING`, fournisseurs connus) sont comparés sur des
    mots sans accents, coupés aux séparateurs et au camelCase, puis collés :
    « Claude Code », « claude_code », « ClaudeCode » et « claudecode »
    s'écrivent tous `claudecode`. Toute suite d'au moins deux mots d'un
    modèle compte aussi (« Flash Lite ») ; `guideNames` est exporté pour le
    test ;
  - verbes de préférence et mots du cadrage lus par radicaux, sur le texte
    sans accents ; « recommandation » et « option » restent permis ;
  - après le titre et une introduction en un paragraphe, une partie n'a que
    des titres `##`/`###` et des recommandations déclarées ;
  - un « mesuré » est refusé sur une campagne sans configuration ou avec une
    configuration sans run, et son tableau dit les corrigés avec perte de
    fidélité et les non évaluables ;
  - une source de `candidates/` est un run listé par une configuration
    versionnée (et, pour un « mesuré », un run d'une configuration de la
    campagne) ;
  - les ancres ignorent les `#` des blocs de code clôturés ; une ancre sur
    une PR ou une issue a son propre message ; « CLI », « CI », « CD »,
    « MD » ne sont plus des chiffres romains ;
  - `readGuideParts` et `readRetiredIds` refusent un `docs/guide/` ou un
    `retired-ids.json` absent ou mal formé.
- `report/html.ts` : `safeHref` ; `inline` ne fait un lien que vers
  `http(s)` ou un chemin relatif.
- `report/wording.ts` et `report/public.ts` : les deux libellés de perte de
  fidélité et de non évaluable sont partagés entre la page publique et le
  guide.
- `report/generate.ts` : plus de guide silencieusement vide.
- `docs/guide/migrer.md` : `#migrer-copie-expurgee` décrit ce que fait
  vraiment `scripts/legacy-copy.ts` ; la piste
  `#migrer-inventaire-des-regles` est retirée et son identifiant est inscrit
  dans `docs/guide/retired-ids.json`. `site/guide/migrer.html` est régénéré.
- `docs/specs/06-campagne-as-is.md` : « Complément du 10/12/2026 » à
  l'amendement du guide.
- `tests/report/guide.test.ts` : un cas par contournement de la revue, des
  témoins pour chaque refus nouveau.

## Les choix faits et pourquoi

- **Contrôler le texte rendu plutôt que d'enrichir les motifs sur le
  Markdown** (décision de Karim) : écarté, lister chaque balisage possible.
  Le texte rendu est ce que lit la lectrice ; une seule transformation ferme
  d'un coup le gras, le code, les liens et l'Unicode.
- **Invisibles : retirés pour la lecture et refusés à part** : écarté, les
  retirer seulement. Les retirer permet aux autres contrôles de voir le mot
  (« deux », « Claude ») ; les refuser nomme le caractère dans le message.
- **Noms comparés « collés »** : écarté, une liste de variantes par nom. En
  collant les mots du texte, une seule comparaison couvre espaces, tirets
  insécables, soulignés et camelCase. Les accents sont retirés des deux côtés.
- **Sous-suites d'au moins deux mots pour les modèles seulement** : écarté,
  chaque mot isolé (« code », « lite », « high » feraient des faux refus) ;
  écarté aussi, les sous-suites des identifiants de configuration, qui
  contiennent « without framing ». « hydrogen », « flash lite » et
  « ai studio » sont ajoutés à la liste des fournisseurs : ils viennent des
  ADR et de l'offre, pas des champs de configuration lus.
- **Radicaux, pas listes de conjugaisons** (décision de Karim), avec deux
  bornes décidées seul : `recommand-` sauf `recommandation`, utilisé par
  l'introduction de « Vérifier » ; `opt-` réduit aux formes du verbe
  (`opte`, `optez`, `opté`…), sinon « option » et « optimiser » seraient
  refusés. `cadr-` refuse aussi « cadre » : accepté, c'est un garde-fou et
  « cadre » s'évite.
- **Un seul paragraphe d'introduction, jamais une liste** : écarté, tout
  texte avant le premier `##`. Les deux parties versionnées n'ont qu'un
  paragraphe d'introduction ; plus large, le contournement restait ouvert.
- **Zéro run refusé pour toute la recommandation** : écarté, n'afficher que
  les configurations qui ont des runs. Une ligne « 0 sur 0 » ou absente
  laisserait croire à un fait mesuré (règle « rien vu, jamais réussi »).
- **Libellés partagés laissés hors d'`escapeHtml`** : écarté, les échapper.
  L'apostrophe deviendrait `&#39;` et changerait `site/public.html` ; ce
  sont des constantes du code, pas un texte d'auteur.
- **Piste « inventaire des règles » retirée** (décision de Karim) : aucune
  source autorisée pour une piste (fiche, rétro, PR, issue, candidat, ADR,
  spec) ne la porte ; elle n'est que dans `docs/PLAN.md`, et `sourceKind`
  n'est pas élargi pour la sauver. Son identifiant est retiré pour ne
  jamais resservir.
- **`readRetiredIds` exporté** pour tester les trois refus sur un dossier
  temporaire, sans dépôt Git.

## Difficultés rencontrées

- **Test du « mesuré » sur zéro run refusé par le typage.** Symptôme :
  `tsc` refuse `header: undefined` dans la fixture (`exactOptionalPropertyTypes`).
  Cause : `header` est optionnel, pas « undefined permis ». Résolution :
  retirer la clé par décomposition (`const { header: _header, ...withoutHeader }`).
- **Partager les libellés aurait changé la page publique.** En les passant
  dans `escapeHtml`, l'apostrophe de « n'a pas pu vérifier » devenait une
  entité et `site/public.html` différait. Repéré à la relecture du diff avant
  de lancer les tests ; résolution : libellés hors de l'échappement, comme
  avant.
- **Première réécriture de `#migrer-copie-expurgee` inexacte.** Elle disait
  « les données qui révèlent un piège » ; l'ADR 0010 et `scripts/legacy-copy.ts`
  disent que `dossiers.json` est réduit aux dossiers qu'aucune réservation ne
  cite. Résolution : « les données que le banc se réserve », et la recette du
  conteneur (`Dockerfile`) ajoutée à la liste.
- **Régénération obligatoire de `site/guide/migrer.html`.** Après la
  correction de `migrer.md`, `tests/report/report.test.ts` échouait (« are
  exactly the pages the generator produces »). `site/` est hors de la liste
  `report/`, `docs/`, `tests/report/` du ticket ; c'est la sortie générée de
  `docs/guide/`, régénérée par `node runner/cli.ts report`, seul ce fichier
  change.
- **Test « autre campagne » impossible avec les fichiers versionnés.** Une
  seule campagne est versionnée (`results/campaigns/20261203-25755f0-reference.json`) :
  le test injecte une seconde campagne dans l'ensemble des fichiers versionnés
  du contexte, et vérifie que le refus vient de « not the campaign » et non
  de « not versioned ».
- **Mise en forme dans l'adresse d'un lien** (relecture ciblée de Gemini sur
  #295, point 1, bloquant). `inline()` appliquait le gras avant de lire les
  liens : `[u](https://example.invalid/**x**)` mettait un `<strong>` dans
  l'attribut `href`, et `renderedText` coupait la balise au premier `>`.
  « de[u](…)x » ou « Cl[a](…)ude » passaient, et
  `[ici](**javascript:void**)` passait `safeHref`. Correction : les liens
  sont lus avant le gras, leur adresse n'est jamais mise en forme, et
  `safeHref` refuse une adresse qui contient `*`, `<`, `>`, un guillemet
  ou un accent grave.
- **Caractères de contrôle et marques invisibles** (relecture ciblée de
  Gemini sur #295, point 2, bloquant). Le contrôle ne refusait que
  `\p{Cf}` : un `\p{Cc}` (U+0001) ou une marque sans chasse `\p{Mn}`
  (U+034F, sélecteurs de variante U+FE00…) coupait « deux », « Préférez »,
  « cadrage », « IV » ou « meilleur », et U+0001 devant `javascript:`
  passait `safeHref`. Correction : le texte est normalisé NFC puis
  `\p{Cc}` (hors fin de ligne et tabulation), `\p{Cf}` et `\p{Mn}`
  restants sont refusés et retirés pour la lecture ; `safeHref` refuse
  une adresse qui en contient. L'ordre compte : NFC d'abord, sinon les
  accents décomposés du français seraient retirés au lieu d'être composés.
  Les deux parties versionnées n'en contiennent aucun (vérifié sur
  `docs/guide/*.md`, 0 chacune).
- **Run substitué accepté par un « mesuré »** (relecture ciblée de Gemini
  sur #295, point 3). Le contrôle vérifiait que le run était dans le dossier
  d'une configuration de la campagne, pas qu'il était compté : un run
  substitué, hors de N, passait. Correction : seul un run de
  `section.profile.runs` appuie un « mesuré ». La fixture du test donne
  désormais à chaque section des runs dans son propre dossier de
  `candidates/`.
- **Clôtures de code mal lues** (relecture ciblée de Gemini sur #295, point
  4). La première correction basculait « dans un bloc / hors d'un bloc » à
  chaque ligne en ```` ``` ```` ou `~~~` : une clôture plus longue autour d'une
  plus courte, `~~~` autour de ```` ``` ````, et ```` ```code``` ```` sur une ligne la
  trompaient. Correction : les règles de CommonMark (même caractère, longueur
  au moins égale, rien après la fermeture ; une ouverture en accents graves
  n'en contient pas d'autre), écrites sans dépendance nouvelle. Pendant le
  test rouge, un premier cas imbriqué passait par hasard (les bascules
  retombaient juste) : il a été réécrit pour échouer sur l'ancien code.
- **Faux refus d'un lien écrit dans du code** (relecture ciblée de Gemini
  sur #295, point 5). Le contrôle des liens lisait le Markdown brut, alors
  qu'`inline()` ne fait pas de lien dans du code en ligne. L'exemple de la
  revue (« N'utilisez pas `lien javascript:void` dans la page. ») passait
  déjà, vérifié par une sonde dans `.probes/` ; le faux refus réel était
  ``[lien](javascript:void)`` écrit dans du code. Correction :
  `inline()` et le contrôle partagent la même lecture (`inlinePieces`), et
  le contrôle ne regarde que les liens qu'elle trouve (`inlineLinks`). Les
  deux phrases sont en test de non-refus.
- **Dossiers temporaires laissés par les tests** (relecture ciblée de Gemini
  sur #295, point 6). Les tests des fichiers du guide créaient quatre
  dossiers `guide-*` par exécution, jamais retirés. Mesuré dans la session :
  80 dossiers dans `$TMPDIR` avant une exécution, 84 après. Correction :
  `afterAll` les retire ; un test du `describe` suivant vérifie qu'aucun
  ne reste (rouge sur l'ancien code). Après la correction : 84 avant, 84
  après ; les 84 laissés par les exécutions de la session ont été retirés.
- **Nombres et comparaisons sans accents** (relecture ciblée de Gemini sur
  #295, point 7). Noms, verbes et cadrage se lisaient sans accents, mais pas
  les nombres ni les mots interdits d'un « mesuré » : « troisieme »,
  « premiere », « moitie », « superieur », « majorite » passaient.
  Correction : `numbersIn` et le contrôle d'un « mesuré » lisent aussi le
  texte sans accents, avec des listes sans accents.
- **« cadre » refusé comme un mot du cadrage** (relecture ciblée de Gemini
  sur #295, point 8). `cadr\p{L}*` refusait « dans le cadre de » et
  « dans un cadre précis ». Correction : `cadrag…` et les formes du verbe
  (`cadrer`, `cadrez`, `cadré`…) seulement, lues sur le texte accentué ;
  « cadre » et « cadres » passent, en tests de non-refus. L'expression
  proposée par la revue, `cadr(?:ag|er|e(?:r|s|z|nt)?|ant)`, aurait encore
  refusé « cadre » (`e` seul) et laissé passer « cadrage » (`ag` suivi
  d'une lettre) : elle n'a pas été reprise telle quelle. Sur le texte sans
  accents, « cadré » et « cadre » s'écrivent pareil : le cadrage se lit
  donc sur le texte accentué, et « cadre » écrit pour « cadré » passe.
- **Point de code ignorable qui n'est ni `Cf` ni `Mn`** (dernière
  relecture de Gemini sur #295, remarque 1). U+3164 (remplissage hangul) est
  une lettre (`Lo`) que l'écran n'affiche pas : « de\u3164ux » et
  « Pré\u3164férez » passaient. Correction : `INVISIBLE` ajoute
  `\p{Default_Ignorable_Code_Point}`, propriété que Node reconnaît (vérifié
  dans la session : U+3164 y répond vrai, « é » faux).

## Leçons

- Un contrôle de texte lit ce que voit la lectrice, pas la source : chaque
  contournement de la revue passait entre le Markdown et la page.
- Un test dont le motif accepte deux messages (`not versioned|not the
  campaign`) ne prouve rien du second : la revue l'a montré, le nouveau test
  exige l'un et exclut l'autre.
- Un nom à tester doit être absent des listes déjà présentes : les anciens
  cas (`claude-sonnet-5-5`) étaient pris par « claude » et ne testaient pas
  la lecture des configurations.
- Avant de réécrire une recommandation, la relire contre sa source : la
  première réécriture de cette session reprenait déjà un mot trop large.
- Un texte « rendu » n'est fiable que si le rendu l'est : quand le contrôle
  lit la sortie d'un moteur de rendu, il hérite de ses défauts. L'ordre des
  transformations (gras avant liens) suffisait à vider le contrôle (relecture
  de #295, point 1).
- Une liste de caractères « invisibles » se pense en catégories Unicode et
  après normalisation, jamais par exemples : la première correction ne
  visait que `\p{Cf}`, celle des exemples de la revue de #284 (relecture
  de #295, point 2).
- Vérifier qu'une source « appartient » à un ensemble ne suffit pas : il
  faut l'ensemble exact que le fait mesuré compte (ici les runs dans N), pas
  un ensemble voisin (le dossier de la configuration) (relecture de #295,
  point 3).
- Un test rouge se vérifie rouge cas par cas : un cas peut passer par
  coïncidence sur le code fautif et ne rien prouver (relecture de #295,
  point 4, premier cas imbriqué).
- Reproduire l'exemple d'une revue avant de le corriger : celui du point 5
  passait déjà, et c'est une variante voisine qui montrait le défaut.
  Contrôle et rendu partagent une seule lecture, sinon ils divergent.
- Un test qui écrit hors du dépôt nettoie ce qu'il écrit, et ce nettoyage
  se teste : sinon la fuite s'accumule à chaque exécution sans que rien
  n'échoue (relecture de #295, point 6).
- Une normalisation décidée pour un contrôle s'applique à tous les contrôles
  du même texte : la première correction avait plié les accents pour trois
  contrôles sur cinq (relecture de #295, point 7).
- Plier les accents n'est pas neutre : un nom et un participe peuvent se
  confondre (« cadre », « cadré »). Chaque liste de mots choisit la forme
  du texte qu'elle lit (relecture de #295, point 8).
- Pour « ce qui ne s'affiche pas », la propriété Unicode faite pour cela
  (`Default_Ignorable_Code_Point`) vaut mieux qu'une liste de catégories
  générales : une lettre peut être invisible (dernière relecture de #295).

## Vérifier soi-même

```sh
npx vitest run --project pure tests/report/
```

Observé sur `f3d0069`, arbre propre : `Test Files  5 passed (5)`,
`Tests  259 passed (259)`.

```sh
npx tsc --noEmit
```

Observé sur `f3d0069`, arbre propre : aucune sortie, code 0.

```sh
git switch --detach bc689dd && npx vitest run --project pure tests/report/guide.test.ts; git switch -
```

Le test rouge seul, sur le code de `main` (commit `bc689dd`, qui n'ajoute
que le test) : observé dans la session, juste avant ce commit, sur un arbre
où seul ce fichier différait de `main` : `Tests  78 failed | 66 passed (144)`.

```sh
node -e 'console.log("Zéro".normalize("NFC")==="Zéro", /\p{Cf}/u.test("​"), /\p{Cf}/u.test(" "))'
```

Observé : `true true false`.

## Pour aller plus loin

- Limites connues laissées en remarque : chiffres romains en minuscules ou
  d'une lettre, ordinaux anglais au-delà de « third », « billion »,
  « dozen » passent toujours.
- Une PR ou une issue au numéro inventé passe sans réseau (limite déjà
  écrite dans #284).
- Le premier « mesuré » réel s'écrira après la phase D, sur la campagne
  comptée.
- Limites assumées après la relecture de #295 (spec 06, complément du
  10/12/2026), observées par une sonde de la session : `gemma3:12b` n'est
  refusé que par ses chiffres et « Gemma » seul passe ; « le fichier
  choisi », « les règles adoptées », « les cas favorisés » sont refusés
  sans exprimer de préférence ; « aider » est refusé parce que c'est un nom
  d'outil. Après la dernière relecture : le futur et le conditionnel de
  « cadrer » et d'« opter » passent (« On cadrera la livraison. »,
  « Vous opterez pour cet agent. »), et « Un encadré résume la règle. » est
  refusé. Le contrôle lexical ne vise pas l'exhaustivité : la relecture
  humaine reste la dernière barrière.
