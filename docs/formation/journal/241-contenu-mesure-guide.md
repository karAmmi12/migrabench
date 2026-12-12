# #241 · Étape 6 · S9. Guide v1 (partie : le contenu mesuré)

## Objectif

La première partie du ticket a construit les règles du guide et son contenu
« observé » et « piste » (`241-guide-v1.md`). Depuis #239, la campagne AS-IS est
versionnée : un « mesuré » a enfin une source. Cette partie relit chaque
recommandation face à la campagne et écrit ce qu'elle permet de mesurer, sans
comparer ni conseiller un outil.

## Notions à connaître

- **Niveaux du guide** : un « mesuré » cite une campagne comptée et un piège ;
  un « observé » cite une fiche, une rétro, une PR ou un run ; une « piste »
  n'est pas testée. Source du dépôt : `docs/specs/06-campagne-as-is.md`,
  « Guide v1 » et ses compléments datés.
- **Clé d'un « mesuré »** : `results/campaigns/<campagne>.json#<piège>`. Le
  générateur y lit k sur N pour toutes les configurations ; l'auteur n'écrit
  aucun nombre. Source du dépôt : `report/guide.ts`, `measuredFacts`.
- **Piège non corrigé ou non vérifié** : le score compte contre le candidat un
  piège que le banc n'a pas pu vérifier. Le tableau le dit à côté du total.
  Source du dépôt : `report/unchecked.ts` et
  `docs/adr/0008-resultats-des-portes.md`.

## Ce qui a été construit

- `docs/guide/verifier.md` : six recommandations « mesurées », une par piège de
  la campagne, chacune une action de vérification ; l'introduction distingue
  l'observé du mesuré.
- `docs/guide/migrer.md` : l'introduction renvoie aux faits mesurés ; aucun
  niveau n'y change.
- `report/guide.ts` et `report/public.ts` : une mise en garde avant le premier
  chiffre mesuré et son rappel, la gamme de prix à côté des chiffres, une légende exacte.
  Les phrases sont partagées avec la page publique.
- `report/wording.ts` et `site/public.html` : l'explication du piège des
  tableaux dit ce que la porte compte.
- `site/guide/` : les deux pages régénérées.
- `tests/report/guide.test.ts` : la mise en garde, et le guide versionné (un
  « mesuré » par piège, refus sur une campagne de démonstration).
  `tests/report/report.test.ts` : la démonstration ne rend plus que les deux
  pages du rapport.
- `README.md` et `docs/specs/06-campagne-as-is.md` : qui publie sa propre
  campagne réécrit les recommandations mesurées ; ligne datée du 12/12.

## Les choix faits et pourquoi

- **Aucune recommandation existante ne change de niveau.** La campagne n'a
  comparé ni copie expurgée et copie brute, ni façon de versionner, ni pile
  exécutable et pile absente. Écarté : la passer en « mesuré » parce que les
  runs se sont déroulés ainsi ; ce serait montrer un usage, pas un effet.
- **`verifier-pieges-listes` reste « observé »**, alors qu'un run de la campagne
  corrige un piège et en perd un autre. Un « mesuré » ne lit qu'un piège à la
  fois, donc son tableau ne montrerait pas cette simultanéité. Écarté : citer ce
  seul run en source, ce qui désignerait une seule configuration.
- **`verifier-configuration-du-typage` reste « observé »** : dans la campagne,
  des candidats rangent leur réglage hors de la racine et le banc ne le lit pas.
  C'est une limite du banc, pas une configuration qui ne vérifie rien.
- **Six recommandations nouvelles, une par piège**, au lieu de n'en écrire que
  pour certains : choisir les pièges reviendrait à choisir ce que le lecteur
  voit d'un outil. Un test impose la liste complète, dans l'ordre du score.
- **Une mise en garde écrite par le générateur**, avant tout chiffre (ADR 0015,
  décision 6). Écarté : l'écrire dans le Markdown, où les nombres et les noms
  d'outils sont refusés.
- **Les règles du guide ne sont pas assouplies** : aucune liste de mots ni
  aucun contrôle de `report/guide.ts` n'a changé.

## Difficultés rencontrées

- Le guide versionné cite maintenant une vraie campagne : rendu avec le modèle
  de la démonstration, comme le faisait `tests/report/report.test.ts`, il est
  refusé. Résolution : ces tests rendent les deux pages du rapport seulement,
  et le refus a son propre test.
- Un premier texte de `migrer.md` parlait de « façons de guider l'agent ». Il
  passait le contrôle, mais contournait les mots du cadrage par un synonyme.
  Retiré à la relecture, avant le commit.
- Après l'ajout de la mise en garde, un test lisait le nom de l'outil dans
  celle-ci au lieu de la ligne du tableau. Résolution : il ne lit que les
  lignes du tableau.
- La revue de spec a trouvé quatre phrases qui en disaient plus que la mesure,
  corrigées :
  - les tableaux de mise en page « égarent les lecteurs d'écran » : la porte
    compte des tableaux, elle ne mesure pas cet effet ;
  - l'introduction disait que les recommandations « viennent des runs » : seuls
    les chiffres en viennent, et certains runs n'ont pas pu être vérifiés ;
  - « espaces superflus compris » : sur la fiche, seule une valeur faite
    d'espaces est refusée ;
  - le conseil sur le texte réaffiché visait tous les écrans, alors que la clé
    ne lit que la recherche.
- La même revue a relevé la légende « run par run » d'un tableau qui donne des
  totaux. Corrigée en « par configuration », test rouge d'abord.
- La revue de normes a relevé deux phrases construites deux fois (gamme de prix,
  « ne recommande aucun outil ») et une phrase au sujet ambigu dans
  `migrer.md`. Corrigées.
- La page publique affirmait, avant ce ticket, que les tableaux imbriqués
  « égarent les lecteurs d'écran ». Signalé dans la PR, corrigé à la demande de
  Karim : la phrase dit maintenant ce que compte `gates/accessibility.ts`, test
  rouge d'abord.
- La relecture externe de #302 (Gemini, sur `6224845`, aucun bloquant) a trouvé
  les points suivants, corrigés, test rouge d'abord :
  - la mise en garde était en haut de la page, loin des chiffres, et un lien
    vers l'ancre d'un piège ne la montrait pas : elle est sous le titre de la
    section mesurée, et chaque recommandation mesurée la rappelle par un lien ;
  - la limite du modèle personnalisé manquait, et les lignes des tableaux
    donnaient un prix sans unité et pas l'accès : ajoutés ;
  - N, « run non complet » et « que le banc n'a pas pu vérifier » n'étaient pas
    définis, et le périmètre était en jargon : définis, réécrit ;
  - cinq phrases étaient imprécises (tableaux de données, accès direct par
    adresse, blocage à la frappe, clavier, contrôle sans examen) : recalées sur
    les portes, l'oracle et le lexique de la page publique ;
  - la question du critère Accessibilité parlait de lecteur d'écran. Elle dit
    ce que la porte vérifie. Les scénarios au clavier comptent dans
    « Fidélité » (`score/profile.ts`), et la question le dit.

## Leçons

- Une campagne ne renforce que ce qu'elle a fait varier ou compté : relire
  chaque conseil avec cette question a évité de monter des niveaux à tort.
- Sous l'étiquette « mesuré », la phrase se relit contre la clé, pas contre le
  bon sens : les quatre phrases trop larges étaient plausibles.
- Un contrôle lexical qui passe ne prouve pas que la règle est respectée : un
  synonyme l'avait franchi.
- Un texte jamais affiché sur de vraies données peut être faux sans que rien
  échoue : la légende n'est apparue qu'avec le premier « mesuré ».
- Une mise en garde se place là où le lecteur arrive, pas là où la page
  commence : chaque recommandation a son ancre, donc son entrée directe.

## Vérifier soi-même

```sh
npx vitest run --project pure tests/report/guide.test.ts
```

Observé sur `4a7d798`, arbre propre : `Tests  189 passed (189)`.

```sh
npx vitest run --project pure
```

Observé sur `4a7d798`, arbre propre : `Test Files  166 passed (166)`,
`Tests  3060 passed (3060)`.

```sh
npm run -s migrabench -- report && git status --short site/
```

Observé sur `4a7d798` : aucune page modifiée sous `site/`.

```sh
git diff main --stat -- gates oracle score fixtures prompts results candidates
```

Observé sur `4a7d798` : aucune sortie.

## Pour aller plus loin

- #242 : la lecture non technique.
- L'étape 7 (cadrage) : la piste `migrer-pile-executable` pourra y être testée.
