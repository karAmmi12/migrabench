# #203 · Étape 5 · S7. migrabench report : pages technique et publique

## Objectif

Le score (#197 à #202) calcule des profils de runs et d'outils, mais rien ne
les montre encore à un lecteur. Ce ticket écrit `migrabench report` : deux
pages HTML autonomes, une technique et une publique, générées depuis les
seuls résultats versionnés. Le critère de fin de l'étape 5 se prouve sur une
campagne de démonstration : le legacy (cinq références de la campagne
20261203-25755f0) face au candidat d'essai. Le candidat d'essai n'est jamais
compté (ADR 0010), et la démonstration est annoncée en tête des deux pages.

## Notions à connaître

- **Campagne de démonstration, démonstration, rapport** : définis dans
  `GLOSSARY.md` (section « Score ») ; les deux derniers sont ajoutés par ce
  ticket. Les règles du rapport sont dans `docs/specs/05-score.md`, section
  « `migrabench report` ».
- **Politique de sécurité du contenu (CSP)** : une page peut déclarer, dans
  une balise `<meta http-equiv="Content-Security-Policy">`, les sources d'où
  le navigateur a le droit de charger quelque chose. `default-src 'none'`
  sert de repli pour tous les types de ressources sans directive propre, et
  `'none'` n'autorise aucune source. Les pages du rapport n'autorisent que
  leur style écrit dans la page (`style-src 'unsafe-inline'`). Source :
  documentation de MDN,
  [Content Security Policy (CSP)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP).
- **Événement `request` de Playwright** : `page.on("request")` est émis
  chaque fois que la page envoie une requête. La sonde de ce ticket s'en
  sert pour relever tout ce qu'une page charge à l'ouverture. Source :
  documentation officielle de Playwright,
  [Page, événement « request »](https://playwright.dev/docs/api/class-page#page-event-request).

## Ce qui a été construit

- `results/demonstrations/` : les cinq mesures de diagnostic du candidat
  d'essai faites au commit 25755f0, copiées octet pour octet de l'artefact
  `measures-har` des exécutions 47001873716, 47002032782, 47002185559,
  47002337751 et 47002499541. Ce sont les cinq exécutions `workflow_dispatch`
  de « Mesures » qui ont produit les cinq références de la campagne. Le
  fichier `20261203-25755f0-trial-claude-code-20261126.json` les cite, chacune
  avec son exécution, son artefact et les empreintes de ses deux fichiers.
- `score/demonstration.ts` : contrôle ce fichier. Il recalcule les
  empreintes et vérifie, pour chaque mesure, l'exécution de CI
  (`environment.ciRun`), qu'elle n'est pas comptée, le candidat, le commit,
  l'arbre propre, et que le dossier porte le nom de la mesure. Il refuse aussi
  d'en laisser une de côté. Il présente ensuite les mesures au profil d'outil
  comme une configuration.
- `score/hypothesis.ts` : `DemonstrationRefusal`, une erreur à part, levée
  avant toute autre vérification quand une configuration vient d'une campagne
  de démonstration.
- `report/` :
  - `model.ts` : le modèle des pages, calculé par `score/` ;
  - `wording.ts` : les textes en clair, sans chiffre ;
  - `html.ts` : la page autonome, l'échappement, les nombres en français, le
    contrôle `externalResources` et le rendu Markdown du guide ;
  - `public.ts` et `technical.ts` : les deux pages ;
  - `load.ts` : la lecture des fichiers versionnés ;
  - `generate.ts` : la génération sous `site/` ;
  - `report.json` : ce que publie le rapport.
- `runner/cli.ts` : la commande `migrabench report`.
- `site/public.html` et `site/technical.html` : les pages versionnées.
- `tests/report/report.test.ts` : il régénère les pages et les compare aux
  versions versionnées. Il vérifie aussi le bandeau, l'absence de verdict,
  l'absence de ressource externe et les textes en clair.
  `tests/score/demonstration.test.ts` teste le contrôle de la démonstration.
- Documentation : `README.md` (« Générer le rapport ») et `GLOSSARY.md`.
- Issue #225 ouverte pour faire entrer le coût d'un run dans les mesures
  avant l'étape 6.

## Les choix faits et pourquoi

- **Cinq mesures du candidat d'essai plutôt qu'une**.
  - Retenu : les versionner toutes et les agréger avec le profil d'outil.
  - Écarté : en choisir une.
  - Raison : les cinq exécutions qui ont produit les références ont aussi
    mesuré le candidat d'essai. En prendre une, ce serait choisir sa mesure ;
    le contrôle refuse d'en laisser une de côté.
  - Effet : la page montre déjà la forme de l'étape 6 (k sur N, médiane
    Lighthouse face à l'intervalle). Les cinq mesures ont les mêmes issues
    jugées (vérifié sur les artefacts avant la copie). La page les nomme
    « mesures répétées du même candidat, pas des essais successifs d'un
    outil ».
- **`results/demonstrations/` plutôt que `results/counted/`**.
  - Raison : ce sont des mesures de diagnostic (`counted: false`), que
    `results/counted/` et le contrôle de provenance des mesures comptées
    n'acceptent pas.
  - Elles sont versionnées parce que la spec veut des pages générées « depuis
    les seuls résultats versionnés ».
- **Refus de l'hypothèse par une erreur à part**.
  - Retenu : `DemonstrationRefusal`, levée en premier, que le rapport
    reconnaît par sa classe.
  - Écarté : que le rapport décide lui-même du refus, ou qu'il reconnaisse le
    texte du message.
  - Raison : le verdict, même refusé, vient de `score/`. Sans ce changement
    d'ordre, la démonstration aurait été refusée pour une autre raison : ses
    configurations ne sont pas celles de la déclaration.
- **Ce que le rapport publie est écrit dans `report/report.json`**.
  - Écarté : prendre « la dernière campagne » du dossier.
  - Raison : un choix implicite changerait les pages sans commit.
- **Pages sans script, avec une CSP**.
  - Raison : rien ne se charge à l'ouverture. La CSP n'est qu'une défense de
    plus : le test statique (`externalResources`) et la sonde regardent le
    HTML et les requêtes eux-mêmes.
- **« Original » dans la page publique, à la place de « legacy »**.
  - Raison : un lecteur non technique ne connaît pas « legacy ». Le lexique de
    la page donne « Original (legacy) ». La page technique garde le
    vocabulaire de `PROTOCOL.md`.
- **Pages versionnées sous `site/`**, prêtes pour GitHub Pages au jalon 6
  bis, sans l'activer.

## Difficultés rencontrées

- **Premier essai du test de démonstration** : une aide de hachage écrite de
  travers dans le test. Corrigée avant le premier lancement, par
  `cited(sha256(...))` de `shared/digest.ts`. Le typage a ensuite refusé une
  campagne « sans démonstration » écrite `demonstration: undefined`. Corrigé
  en retirant les deux clés de l'objet.
- **Suite complète lancée pendant des modifications** :
  - Symptôme : 12 échecs `stack-not-from-this-copy` dans
    `tests/runner/interrupted-measure.test.ts` et
    `tests/runner/interrupted-calibration.test.ts`.
  - Cause : la suite tournait sur le commit 0f060cf pendant que j'éditais des
    fichiers. L'empreinte des contextes d'images a changé en cours de route,
    ce qui est le comportement voulu du banc (README, « Images de la pile et
    copie du dépôt »).
  - Résolution : relancer la suite sur l'arbre propre, sans rien toucher
    pendant qu'elle tourne.
- **Revue spec, un chiffre écrit à la main** : la page publique disait « six
  critères ». Corrigé : le nombre vient de `CRITERIA.length`.
- **Revue spec, la plage d'une valeur** : `rangeText` prenait la première et
  la dernière valeur, pas le minimum et le maximum. L'erreur ne se voyait pas
  sur 25755f0, où les valeurs sont égales. Corrigé par `rangeOf`, avec un
  test sur des valeurs dans le désordre.
- **Revue spec, une note fausse pour la performance** : la note de « pas de
  comparaison possible » disait l'original non mesuré. Lighthouse l'est,
  mais un relevé sans seuil n'agit sur aucun état (ADR 0011). Corrigé : la
  note donne les deux causes et renvoie à « Quelques chiffres ».
- **Revue spec, `audit/malicious` lu sur le relais Node** : la colonne
  « Original » de la faille `audit/malicious` était tirée du bandeau des
  références, donc des dépendances npm du relais. Corrigé : la valeur vient
  de la mesure Maven du legacy, ou « pas de comparaison » sans elle, avec
  test.
- **Revue spec, des valeurs sans lien vers leur run** : la colonne
  « Original » des pièges et le nombre de scénarios n'en avaient pas.
  Corrigé : liens vers les références, et nombre de scénarios donné en plage
  sur les cinq références.
- **Revues spec et normes, un message anglais** : un refus de l'hypothèse
  hors démonstration aurait montré au lecteur non technique le message
  anglais du score. Corrigé : texte en clair, le message reste dans la page
  technique, avec test.
- **Revue normes, plusieurs corrections** :
  - témoin `report/model.ts` ajouté à `tests/gates/passed-rule.test.ts`, qui
    ignore en silence un dossier absent ;
  - commentaire de `report/generate.ts` qui citait un test inexistant ;
  - textes Lighthouse typés par métrique, sans conversion de type ;
  - accesseur `ciRunId` partagé (`score/input.ts`) au lieu de deux copies ;
  - mesures de démonstration lues une seule fois ;
  - libellés des pièges repris de `TRAP_STATE_WORDING`.
- **Relecture de Karim, neuf corrections de la page publique** (PR de suite,
  branche `fix/203-public-page-reading`) :
  - « refusé » se lisait « hypothèse rejetée » : la page dit « Pas de
    verdict : campagne de démonstration » ;
  - la case Performance disait « pas de comparaison possible » quand
    « Quelques chiffres » disait le candidat plus rapide : chaque case donne
    maintenant le détail de ses parties, et la vitesse s'y juge sur les
    relevés que montre « Quelques chiffres » ;
  - « mieux que l'original » cachait d'où venait le mieux (fidélité) ou un
    piège raté (accessibilité) : les parties et la nuance « mais … » le
    disent ;
  - ajouts : la table des failles connues des composants, l'outil et la date
    du candidat d'essai (lus dans son journal au commit du banc), la note sur
    100, la section « Traçabilité ».
- **Relecture de Karim, un défaut du score** : la table des composants
  restait vide de comparaison. Cause : `toolProfile` construisait chaque
  profil de run sans l'audit Maven du legacy, et toutes les lignes d'audit
  restaient « sans référence ». Corrigé par un test rouge
  (`tests/score/tool-profile.test.ts`), puis le passage de
  `campaign.legacyAudit`.
- **Revue normes** :
  - la correspondance entre pièges et critères était refaite dans le
    rapport : elle passe dans `score/traps.ts` (`trapCriteria`), avec test ;
  - le journal de l'agent était lu dans l'arbre de travail : il est lu au
    commit du banc de la campagne ;
  - témoins manquants : une table des composants sans audit du legacy, une
    partie dont l'état diffère selon les runs, la note des dates, un nom pour
    chaque outil et chaque catégorie d'audit ;
  - `stateOfComparisons` prend des `LineComparison`, sans union redondante ;
    erreur `ScoreError` ; regroupements et « dans k sur n » factorisés.
- **Revue spec** :
  - les dates des bases d'avis ne s'affichaient que si elles différaient :
    elles s'affichent toujours, avec l'avertissement quand le score les dit
    différentes ;
  - la vitesse « plus rapide » agrégeait aussi des relevés que la page ne
    montre pas : elle se juge sur la note et le temps d'affichage, détaillés
    dans la case ;
  - les cases Performance et Qualité du code commençaient par des liens sans
    mot : « pas de comparaison d'ensemble » ;
  - la prudence sur le seuil de vitesse avait disparu de la note : elle
    revient (« plus rapide » veut dire « en dehors de la plage, même de
    peu ») ;
  - la nuance d'un piège raté était coupée par les liens, et le lien
    « audit » se lisait « 7 audit » : corrigés.

## Leçons

- **Une plage se teste sur des valeurs qui diffèrent.** Les vraies mesures de
  25755f0 ont des valeurs égales entre références, et une erreur de min et de
  max y était invisible (revue spec). Un test sur des valeurs en désordre l'a
  fixée.
- **Une page publique peut être fausse sans aucun chiffre faux.** Une phrase
  d'explication (« l'original n'a pas été mesuré ») contredisait une ligne
  plus bas. Relire la page publique comme un lecteur qui n'a que la page.
- **Ne rien modifier pendant `npm test`.** Le banc refuse une pile qui ne
  vient pas de la copie, documentation comprise : douze échecs, qui
  n'étaient pas des régressions.
- **Une case de tableau et un chiffre plus bas doivent dire la même chose.**
  Un état d'ensemble (« pas de comparaison possible ») et un détail (« plus
  rapide ») venaient de deux calculs différents du score : la page les
  montrait sans dire lequel était lequel (relecture de Karim).
- **Un profil d'outil se teste sur toutes ses comparaisons.** L'audit restait
  sans référence au niveau de l'outil, et aucun test ne le voyait : seule la
  lecture de la page l'a montré.
- **Une colonne « original » doit dire de quelle mesure elle vient.** Le
  bandeau des références lit le relais Node, pas le legacy : pour les
  dépendances, la référence est l'audit Maven (revue spec).

## Vérifier soi-même

Sorties relevées sur l'arbre de la session qui devient le commit des
corrections de revue (fichiers de la branche, pages régénérées) :

```sh
npm run migrabench -- report
# site/technical.html
# site/public.html

npm test -- tests/report/ tests/score/demonstration.test.ts
# Test Files  2 passed (2)
#      Tests  28 passed (28)
```

Sonde réseau, hors de Git (`.probes/203/no-network.mjs`, à recréer depuis
la description de la PR) :

```sh
node .probes/203/no-network.mjs site/public.html site/technical.html
# {"page":"site/public.html","requests":1,"otherRequests":[],"problems":[]}
# {"page":"site/technical.html","requests":1,"otherRequests":[],"problems":[]}
```

La seule requête est celle de la page elle-même. Témoin : une copie de la
page publique avec une feuille de style et une image externes fait relever
`https://example.invalid/a.css` et `https://example.invalid/x.png`, avec ou
sans CSP.

## Pour aller plus loin

- #225 : le coût d'un run (durée, tokens), aujourd'hui « pas encore mesuré
  par le banc » dans la page publique.
- Jalon 6 bis : le guide (`docs/guide/`, déjà rendu par le générateur) et
  GitHub Pages, sur confirmation de Karim.
- Étape 6 : `report/report.json` recevra les configurations des outils, et
  la page publique montrera un verdict de l'hypothèse.
- Limite connue : la page publique ne lit pas encore les relevés bruités
  au-delà de la note et du LCP de Lighthouse ; le reste est dans la page
  technique.
